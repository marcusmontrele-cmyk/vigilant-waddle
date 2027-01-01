import { db, router, json, error, secrets } from '@appdeploy/sdk';
import { generateJwt } from '@coinbase/cdp-sdk/auth';
import {
  createPublicClient,
  http,
  isAddress,
  isHex,
} from 'viem';
import { base, baseSepolia } from 'viem/chains';

const APP_URL = 'https://merchant-treasury-dashboard-orn9z1.v2.appdeploy.ai';
const NONCE_TABLE = 'wallet_auth_nonces';
const SESSION_TABLE = 'wallet_auth_sessions';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const NONCE_TTL_MS = 5 * 60 * 1000;

type NonceRecord = {
  id: string;
  address: string;
  chainId: number;
  nonce: string;
  message: string;
  expiresAt: number;
  used: boolean;
};

type SessionRecord = {
  id: string;
  address: string;
  chainId: number;
  createdAt: number;
  expiresAt: number;
};

function randomHex(bytes = 32) {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return Array.from(value, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function tokenHash(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function bearerToken(event: any): string | null {
  const headers = event?.headers ?? {};
  const value = headers.authorization ?? headers.Authorization ?? '';
  const match = /^Bearer\s+([A-Za-z0-9]+)$/i.exec(String(value));
  return match?.[1] ?? null;
}

async function readSessionByToken(token: string | null) {
  if (!token || token.length < 32) return null;
  const id = await tokenHash(token);
  const [session] = await db.get<SessionRecord>(SESSION_TABLE, [id], { consistent: true });
  if (!session || session.expiresAt <= Date.now()) {
    if (session) await db.delete(SESSION_TABLE, [id]);
    return null;
  }
  return { session, id };
}

const CDP_HOST = 'api.cdp.coinbase.com';
const CDP_API_BASE = 'https://api.cdp.coinbase.com';

async function readCdpCredentials() {
  const names = await secrets.listSecretNames();
  if (!names.includes('CDP_API_KEY_ID') || !names.includes('CDP_API_KEY_SECRET')) {
    return null;
  }
  const [apiKeyId, apiKeySecret] = await Promise.all([
    secrets.readSecret('CDP_API_KEY_ID'),
    secrets.readSecret('CDP_API_KEY_SECRET'),
  ]);
  if (!apiKeyId.trim() || !apiKeySecret.trim()) return null;
  return { apiKeyId: apiKeyId.trim(), apiKeySecret: apiKeySecret.trim() };
}

async function coinbaseLiveGet(path: string) {
  const credentials = await readCdpCredentials();
  if (!credentials) throw new Error('CDP credentials are not configured.');

  const token = await generateJwt({
    apiKeyId: credentials.apiKeyId,
    apiKeySecret: credentials.apiKeySecret,
    requestMethod: 'GET',
    requestHost: CDP_HOST,
    requestPath: path,
    expiresIn: 120,
  });

  const response = await fetch(CDP_API_BASE + path, {
    method: 'GET',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    throw new Error('Coinbase returned ' + response.status + '.');
  }
  return await response.json() as Record<string, any>;
}

function coinbaseReadError(cause: unknown) {
  const message = cause instanceof Error ? cause.message : '';
  if (message.includes('returned 401')) {
    return error('Coinbase rejected the Live API credentials. Verify the key belongs to the Live CDP environment and has account read permissions.', 502);
  }
  if (message.includes('returned 403')) {
    return error('Coinbase requires approved business verification and a linked Coinbase Business or Prime account before Custodial APIs can be used.', 403);
  }
  if (message.includes('returned 429')) {
    return error('Coinbase rate-limited this request. Wait briefly, then retry.', 429);
  }
  if (message.includes('credentials are not configured')) {
    return error('Store the Live CDP API key ID and secret in the secure app settings first.', 409);
  }
  return error('Coinbase could not be reached. No funds were moved; retry the read-only request later.', 502);
}

async function requireBaseMainnetSession(event: any) {
  const result = await readSessionByToken(bearerToken(event));
  if (!result || result.session.chainId !== 8453) return null;

  const names = await secrets.listSecretNames();
  if (!names.includes('CDP_CUSTODY_ALLOWED_WALLET')) return null;
  const allowedWallet = (await secrets.readSecret('CDP_CUSTODY_ALLOWED_WALLET')).trim();
  if (!isAddress(allowedWallet, { strict: false })) return null;
  if (result.session.address.toLowerCase() !== allowedWallet.toLowerCase()) return null;

  return result.session;
}


const FIAT_SANDBOX_BASE = 'https://sandbox.cdp.coinbase.com';
const FIAT_WEBHOOK_TABLE = 'cdp_fiat_webhook_secrets';
const FIAT_EVENTS_TABLE = 'cdp_fiat_webhook_events';

async function readFiatSandboxCredentials() {
  const names = await secrets.listSecretNames();
  if (!names.includes('CDP_SANDBOX_API_KEY_ID') || !names.includes('CDP_SANDBOX_API_KEY_SECRET')) {
    throw new Error('Sandbox CDP API credentials are not configured.');
  }
  const [apiKeyId, apiKeySecret] = await Promise.all([
    secrets.readSecret('CDP_SANDBOX_API_KEY_ID'),
    secrets.readSecret('CDP_SANDBOX_API_KEY_SECRET'),
  ]);
  if (!apiKeyId.trim() || !apiKeySecret.trim()) {
    throw new Error('Sandbox CDP API credentials are not configured.');
  }
  return { apiKeyId: apiKeyId.trim(), apiKeySecret: apiKeySecret.trim() };
}

async function coinbaseSandboxRequest(method: 'GET' | 'POST', path: string, body?: Record<string, unknown>) {
  const credentials = await readFiatSandboxCredentials();
  const token = await generateJwt({
    apiKeyId: credentials.apiKeyId,
    apiKeySecret: credentials.apiKeySecret,
    requestMethod: method,
    requestHost: 'sandbox.cdp.coinbase.com',
    requestPath: path,
    expiresIn: 120,
  });
  const response = await fetch(FIAT_SANDBOX_BASE + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8500),
  });
  if (!response.ok) {
    const status = response.status;
    const safeMessage = status === 401
      ? 'Coinbase rejected the Sandbox API key. Check the key ID, secret, and API permissions.'
      : status === 403
        ? 'Coinbase Sandbox denied this operation. Check customer capability approval and API permissions.'
        : status === 429
          ? 'Coinbase Sandbox rate-limited this request. Wait briefly and retry.'
          : 'Coinbase Sandbox returned an error (HTTP ' + status + ').';
    throw new Error(safeMessage);
  }
  return await response.json() as Record<string, any>;
}

async function requireFiatSandboxSession(event: any, tokenOverride?: string) {
  const result = await readSessionByToken(tokenOverride ?? bearerToken(event));
  if (!result || result.session.chainId !== 8453) return null;
  const names = await secrets.listSecretNames();
  if (!names.includes('CDP_FIAT_ALLOWED_WALLET')) return null;
  const allowedWallet = (await secrets.readSecret('CDP_FIAT_ALLOWED_WALLET')).trim();
  if (!isAddress(allowedWallet, { strict: false })) return null;
  return result.session.address.toLowerCase() === allowedWallet.toLowerCase()    ? result.session
    : null;
}

function requesterIp(event: any): string | null {
  const direct = event?.requestContext?.http?.sourceIp
    || event?.requestContext?.identity?.sourceIp;
  if (typeof direct === 'string' && direct.length <= 64) return direct;
  const headers = event?.headers ?? {};
  const forwarded = headers['x-forwarded-for'] ?? headers['X-Forwarded-For'];
  if (typeof forwarded === 'string') {
    const first = forwarded.split(',')[0].trim();
    if (first.length <= 64) return first;
  }
  return null;
}

async function encryptWebhookSecret(secret: string, keyMaterial: string) {
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(keyMaterial));
  const key = await crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(secret));
  return {
    iv: Array.from(iv, byte => byte.toString(16).padStart(2, '0')).join(''),
    ciphertext: Array.from(new Uint8Array(ciphertext), byte => byte.toString(16).padStart(2, '0')).join(''),
  };
}

async function decryptWebhookSecret(ivHex: string, ciphertextHex: string, keyMaterial: string) {
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(keyMaterial));
  const key = await crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['decrypt']);
  const fromHex = (value: string) => new Uint8Array(value.match(/.{1,2}/g)?.map(part => parseInt(part, 16)) ?? []);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromHex(ivHex) }, key, fromHex(ciphertextHex));
  return new TextDecoder().decode(plain);
}

async function verifyFiatWebhook(rawBody: string, signatureHeader: string, secret: string) {
  const fields = signatureHeader.split(',').map(part => part.trim());
  const timestamp = fields.find(part => part.startsWith('t='))?.slice(2);
  const supplied = fields.find(part => part.startsWith('v0='))?.slice(3);
  const seconds = Number(timestamp);
  if (!timestamp || !supplied || !Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(timestamp + '.' + rawBody));
  const expected = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (expected.length !== supplied.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return mismatch === 0;
}

export const handler = router({
  'GET /api/_healthcheck': [async () => json({ message: 'Success' })],

  'GET /api/reconciliation/transactions': [
    async ({ event }) => {
      const session = await readSessionByToken(bearerToken(event));
      if (!session || session.session.chainId !== 8453) return error('Verify the authorized owner wallet on Base Mainnet first.', 401);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(session.session.address.toLowerCase()));
      const ownerKey = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 40);
      const table = 'recon_' + ownerKey;
      const page = await db.list<Record<string, any>>(table, { limit: 100 });
      return json({ transactions: page.items.sort((a, b) => Number(b.importedAt || 0) - Number(a.importedAt || 0)) });
    },
  ],

  'POST /api/reconciliation/import': [
    async ({ body }) => {
      const input = body as { token?: string; transactions?: Array<{ id: string; merchant: string; kind: string; amount: number; status: string; date: string }> };
      const sessionResult = await readSessionByToken(input?.token ?? null);
      if (!sessionResult || sessionResult.session.chainId !== 8453) return error('Verify the authorized owner wallet on Base Mainnet first.', 401);
      if (!Array.isArray(input.transactions) || input.transactions.length < 1 || input.transactions.length > 100) return error('Import must contain between 1 and 100 transaction rows.', 400);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionResult.session.address.toLowerCase()));
      const ownerKey = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 40);
      const table = 'recon_' + ownerKey;
      const importedAt = Date.now();
      const records = input.transactions.map(item => {
        if (!item || typeof item.id !== 'string' || !/^[A-Za-z0-9._:-]{1,100}$/.test(item.id)
          || typeof item.merchant !== 'string' || !item.merchant.trim() || item.merchant.length > 200
          || typeof item.kind !== 'string' || !item.kind.trim() || item.kind.length > 100
          || typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount <= 0
          || !['Settled', 'Pending', 'Review'].includes(item.status)
          || typeof item.date !== 'string' || !item.date.trim() || item.date.length > 100) {
          throw new Error('A transaction row failed server-side validation.');
        }
        return { id: item.id, record: { id: item.id, merchant: item.merchant.trim(), kind: item.kind.trim(), amount: item.amount, status: item.status, date: item.date.trim(), importedAt } };
      });
      const results = await db.tx.update(table, records);
      if (results.some(result => !result)) return error('One or more transaction records could not be saved. Refresh and retry the import.', 503);
      return json({ imported: records.length, message: records.length + ' transaction rows saved to your private owner ledger.' });
    },
  ],

  'POST /api/wallet-auth/nonce': [
    async ({ body }) => {
      const input = (body || {}) as { address?: string; chainId?: number };
      const address = input.address;
      const chainId = Number(input.chainId);
      if (!address || !isAddress(address, { strict: false })) {
        return error('A valid wallet address is required.', 400);
      }
      if (chainId !== 8453 && chainId !== 84532) {
        return error('Please switch to Base Mainnet or Base Sepolia.', 400);
      }

      const now = Date.now();
      const nonceId = crypto.randomUUID();
      const nonce = randomHex(16);
      const expiresAt = now + NONCE_TTL_MS;
      const message = [
        'Merchant Treasury AI wants you to sign in with your Ethereum account:',
        address,
        '',
        'Sign in to Merchant Treasury AI. This signature proves wallet ownership only; it does not authorize a payment, transfer, token approval, or transaction.',
        '',
        'URI: ' + APP_URL,
        'Version: 1',
        'Chain ID: ' + chainId,
        'Nonce: ' + nonce,
        'Issued At: ' + new Date(now).toISOString(),
        'Expiration Time: ' + new Date(expiresAt).toISOString(),
      ].join('\n');

      const [savedId] = await db.tx.add(NONCE_TABLE, [{
        id: nonceId,
        address: address.toLowerCase(),
        chainId,
        nonce,
        message,
        expiresAt,
        used: false,
      }]);
      if (!savedId) return error('Could not create a wallet challenge. Please retry.', 503);
      return json({ nonceId, message, expiresAt });
    },
  ],

  'POST /api/wallet-auth/verify': [
    async ({ body }) => {
      const input = (body || {}) as {
        nonceId?: string;
        address?: string;
        chainId?: number;
        signature?: string;
      };
      const { nonceId, address, signature } = input;
      const chainId = Number(input.chainId);
      if (!nonceId || !address || !isAddress(address, { strict: false }) || !isHex(signature)) {
        return error('A valid challenge, wallet address, and signature are required.', 400);
      }
      if (chainId !== 8453 && chainId !== 84532) {
        return error('Unsupported network. Use Base Mainnet or Base Sepolia.', 400);
      }

      const [challenge] = await db.get<NonceRecord>(NONCE_TABLE, [nonceId], { consistent: true });
      if (
        !challenge ||
        challenge.used ||
        challenge.expiresAt <= Date.now() ||
        challenge.address !== address.toLowerCase() ||
        challenge.chainId !== chainId
      ) {
        return error('This wallet challenge is invalid or expired. Request a new one.', 401);
      }

      try {
        const client = createPublicClient({
          chain: chainId === 8453 ? base : baseSepolia,
          transport: http(),
        });
        const valid = await client.verifyMessage({
          address: address as `0x${string}`,
          message: challenge.message,
          signature: signature as `0x${string}`,
        });
        if (!valid) return error('Wallet signature could not be verified.', 401);
      } catch {
        return error('Wallet signature verification failed. Please retry.', 401);
      }

      const [consumed] = await db.tx.update(
        NONCE_TABLE,
        [{ id: nonceId, record: { used: true }, if: { used: false } }],
        { patch: true }
      );
      if (!consumed) return error('This wallet challenge has already been used.', 409);

      const token = randomHex(32);
      const id = await tokenHash(token);
      const now = Date.now();
      const [sessionId] = await db.tx.add(SESSION_TABLE, [{
        id,        address: address.toLowerCase(),
        chainId,
        createdAt: now,
        expiresAt: now + SESSION_TTL_MS,
      }]);
      if (!sessionId) return error('Could not create an authenticated session. Please retry.', 503);

      return json({
        authenticated: true,
        address,
        chainId,
        token,
        expiresAt: now + SESSION_TTL_MS,
      });
    },
  ],

  'GET /api/wallet-auth/session': [
    async ({ event }) => {
      const token = bearerToken(event);
      const result = await readSessionByToken(token);
      if (!result) return error('Wallet session is missing or expired.', 401);
      return json({
        authenticated: true,
        address: result.session.address,
        chainId: result.session.chainId,
        expiresAt: result.session.expiresAt,
      });
    },
  ],

  'POST /api/wallet-auth/logout': [
    async ({ body, event }) => {
      const input = (body || {}) as { token?: string };
      const result = await readSessionByToken(input.token ?? bearerToken(event));
      if (result) await db.delete(SESSION_TABLE, [result.id]);
      return json({ authenticated: false });
    },
  ],

  'GET /api/coinbase-custody/status': [
    async () => {
      const names = await secrets.listSecretNames();
      const credentialsConfigured =
        names.includes('CDP_API_KEY_ID') &&
        names.includes('CDP_API_KEY_SECRET');
      const ownerWalletConfigured = names.includes('CDP_CUSTODY_ALLOWED_WALLET');
      return json({
        environment: 'live',
        credentialsConfigured,
        ownerWalletConfigured,
        connectionStatus: credentialsConfigured ? 'credentials_stored_not_verified' : 'credentials_missing',
        businessApprovalRequired: true,
        readOnly: true,
        transfersEnabled: false,
      });
    },
  ],

  'GET /api/coinbase-custody/accounts': [
    async ({ event }) => {
      const session = await requireBaseMainnetSession(event);
      if (!session) {
        return error('Verify the allowlisted custody-owner wallet on Base Mainnet before viewing live custodial account data.', 401);
      }
      try {
        const payload = await coinbaseLiveGet('/platform/v2/accounts?pageSize=100');
        const rawAccounts = Array.isArray(payload.accounts) ? payload.accounts : [];
        const accounts = rawAccounts.map((account: any) => ({
          accountId: String(account.accountId ?? account.id ?? ''),
          name: String(account.name ?? account.displayName ?? 'Coinbase custodial account'),
          type: String(account.type ?? account.accountType ?? 'custodial'),
          status: String(account.status ?? 'unknown'),
        })).filter((account: any) => account.accountId);
        return json({
          environment: 'live',
          readOnly: true,
          accounts,
          nextPageToken: payload.nextPageToken || null,
        });
      } catch (cause) {
        return coinbaseReadError(cause);
      }
    },
  ],

  'GET /api/coinbase-custody/accounts/:accountId/balances': [
    async ({ event, params }) => {
      const session = await requireBaseMainnetSession(event);
      if (!session) {
        return error('Verify the allowlisted custody-owner wallet on Base Mainnet before viewing live custodial account data.', 401);
      }
      const accountId = params.accountId;
      if (!accountId || !/^account_[A-Za-z0-9-]+$/.test(accountId)) {
        return error('A valid Coinbase custodial account ID is required.', 400);
      }
      try {
        const payload = await coinbaseLiveGet(
          '/platform/v2/accounts/' + encodeURIComponent(accountId) + '/balances'
        );
        const rawBalances = Array.isArray(payload.balances) ? payload.balances : [];
        const balances = rawBalances.map((balance: any) => ({
          asset: String(balance.asset ?? balance.currency ?? 'Unknown'),
          amount: String(balance.amount ?? balance.balance ?? '—'),
          available: String(balance.available ?? '—'),
          hold: String(balance.hold ?? '—'),
        }));
        return json({ environment: 'live', readOnly: true, balances });
      } catch (cause) {
        return coinbaseReadError(cause);
      }
    },
  ],


  'GET /api/coinbase-fiat/status': [
    async () => {
      const names = await secrets.listSecretNames();
      const [webhook] = await db.get<{ id: string; subscriptionId: string }>(FIAT_WEBHOOK_TABLE, ['sandbox'], { consistent: true });
      return json({
        environment: 'sandbox',
        credentialsConfigured: names.includes('CDP_SANDBOX_API_KEY_ID') && names.includes('CDP_SANDBOX_API_KEY_SECRET'),
        ownerWalletConfigured: names.includes('CDP_FIAT_ALLOWED_WALLET'),
        webhookConfigured: Boolean(webhook?.subscriptionId),
        productionEnabled: false,
        businessApprovalRequired: true,
      });
    },
  ],

  'POST /api/coinbase-fiat/customers': [
    async ({ body, event }) => {
      const input = (body || {}) as {
        firstName?: string; lastName?: string; email?: string; phoneNumber?: string;
        day?: string; month?: string; year?: string; line1?: string; city?: string;
        state?: string; postCode?: string; testConsent?: boolean; token?: string;
      };
      const session = await requireFiatSandboxSession(event, input.token);
      if (!session) return error('Verify the allowlisted owner wallet on Base Mainnet before provisioning a Sandbox customer.', 401);
      if (input.testConsent !== true) return error('Confirm that this is synthetic Sandbox test data before continuing.', 400);
      const required = [input.firstName, input.lastName, input.email, input.phoneNumber, input.day, input.month, input.year, input.line1, input.city, input.state, input.postCode];
      if (required.some(value => typeof value !== 'string' || !value.trim())) {
        return error('Complete all Sandbox test customer fields.', 400);
      }
      const emailParts = input.email!.split('@');
      if (emailParts.length !== 2 || !emailParts[0] || !emailParts[1].includes('.')) return error('Enter a valid test email address.', 400);
      const ip = requesterIp(event);
      if (!ip) return error('The request IP could not be determined for Coinbase compliance fields.', 400);
      try {
        const acceptedAt = new Date().toISOString();
        const payload = await coinbaseSandboxRequest('POST', '/platform/v2/customers', {
          type: 'individual',
          individual: {
            firstName: input.firstName!.trim(),
            lastName: input.lastName!.trim(),
            email: input.email!.trim(),
            phoneNumber: input.phoneNumber!.trim(),
            fullSsn: '000-00-0000',
            dateOfBirth: { day: input.day!, month: input.month!, year: input.year! },
            address: {
              line1: input.line1!.trim(),
              city: input.city!.trim(),
              state: input.state!.trim(),
              postCode: input.postCode!.trim(),
              countryCode: 'US',
            },
            purposeOfAccount: 'investing',
            sourceOfFunds: 'salary',
          },
          tosAcceptances: [{ versionId: 'us_individual_2026-05-29', language: 'en', acceptedAt }],
          taxAttestations: [{ form: 'us_w9', isExemptBackupWithholding: false, edeliveryConsent: true, acceptedAt }],
          compliance: { requesterIpAddress: ip },
          capabilities: {
            custodyCrypto: { requested: true },
            custodyFiat: { requested: true },
            custodyStablecoin: { requested: true },
          },
        });
        return json({
          customerId: String(payload.customerId ?? ''),
          custodyFiatStatus: payload.capabilities?.custodyFiat?.status ?? 'pending',
          environment: 'sandbox',
          syntheticDataOnly: true,
        });
      } catch (cause) {
        return error(cause instanceof Error ? cause.message : 'Coinbase Sandbox customer creation failed.', 502);
      }
    },
  ],

  'GET /api/coinbase-fiat/customers/:customerId': [
    async ({ event, params }) => {
      const session = await requireFiatSandboxSession(event);
      if (!session) return error('Owner wallet verification is required.', 401);
      if (!/^customer_[A-Za-z0-9-]+$/.test(params.customerId)) return error('Invalid Coinbase customer ID.', 400);
      try {
        const payload = await coinbaseSandboxRequest('GET', '/platform/v2/customers/' + encodeURIComponent(params.customerId));
        return json({
          customerId: String(payload.customerId ?? params.customerId),
          custodyFiatStatus: payload.capabilities?.custodyFiat?.status ?? 'unknown',          custodyFiatRequested: payload.capabilities?.custodyFiat?.requested === true,
        });
      } catch (cause) {
        return error(cause instanceof Error ? cause.message : 'Could not read Sandbox customer status.', 502);
      }
    },
  ],

  'POST /api/coinbase-fiat/destinations': [
    async ({ body, event }) => {
      const input = (body || {}) as { customerId?: string; accountName?: string; token?: string };
      const session = await requireFiatSandboxSession(event, input.token);
      if (!session) return error('Owner wallet verification is required.', 401);
      if (!input.customerId || !/^customer_[A-Za-z0-9-]+$/.test(input.customerId)) return error('A valid Coinbase Sandbox customer ID is required.', 400);
      const ip = requesterIp(event);
      if (!ip) return error('The request IP could not be determined for Coinbase compliance fields.', 400);
      try {
        const customer = await coinbaseSandboxRequest('GET', '/platform/v2/customers/' + encodeURIComponent(input.customerId));
        if (customer.capabilities?.custodyFiat?.status !== 'active') {
          return error('Coinbase custodyFiat capability is not active yet. Refresh customer status and retry after approval.', 409);
        }
        const account = await coinbaseSandboxRequest('POST', '/platform/v2/accounts', {
          owner: input.customerId,
          name: (input.accountName || 'Merchant Treasury Sandbox Account').slice(0, 80),
          compliance: { requesterIpAddress: ip },
        });
        const accountId = String(account.accountId ?? '');
        if (!/^account_[A-Za-z0-9-]+$/.test(accountId)) return error('Coinbase did not return a valid Sandbox account ID.', 502);
        const destination = await coinbaseSandboxRequest('POST', '/platform/v2/deposit-destinations', {
          accountId,
          type: 'fiat',
          fiat: { currency: 'usd' },
          target: { accountId, asset: 'usdc' },
          compliance: { requesterIpAddress: ip },
        });
        const fiat = destination.fiat ?? {};
        return json({
          customerId: input.customerId,
          accountId,
          depositDestinationId: String(destination.depositDestinationId ?? ''),
          status: String(destination.status ?? 'pending'),
          fiat: {
            bankName: fiat.bankName ?? '',
            beneficiaryName: fiat.beneficiaryName ?? '',
            routingNumber: fiat.routingNumber ?? '',
            accountNumber: fiat.accountNumber ?? '',
            bankAddress: fiat.bankAddress ?? '',
            supportedRails: Array.isArray(fiat.supportedRails) ? fiat.supportedRails : ['ach', 'fedwire'],
            referenceCode: fiat.referenceCode ?? '',
          },
          target: { asset: 'usdc', type: 'custodial_account' },
          environment: 'sandbox',
        });
      } catch (cause) {
        return error(cause instanceof Error ? cause.message : 'Could not create the Sandbox fiat deposit destination.', 502);
      }
    },
  ],

  'GET /api/coinbase-fiat/destinations/:destinationId': [
    async ({ event, params }) => {
      const session = await requireFiatSandboxSession(event);
      if (!session) return error('Owner wallet verification is required.', 401);
      if (!/^depositDestination_[A-Za-z0-9-]+$/.test(params.destinationId)) return error('Invalid deposit destination ID.', 400);
      try {
        const payload = await coinbaseSandboxRequest('GET', '/platform/v2/deposit-destinations/' + encodeURIComponent(params.destinationId));
        const fiat = payload.fiat ?? {};
        return json({
          depositDestinationId: String(payload.depositDestinationId ?? params.destinationId),
          status: String(payload.status ?? 'unknown'),
          fiat: {
            bankName: fiat.bankName ?? '',
            beneficiaryName: fiat.beneficiaryName ?? '',
            routingNumber: fiat.routingNumber ?? '',
            accountNumber: fiat.accountNumber ?? '',
            supportedRails: Array.isArray(fiat.supportedRails) ? fiat.supportedRails : [],
            referenceCode: fiat.referenceCode ?? '',
          },
        });
      } catch (cause) {
        return error(cause instanceof Error ? cause.message : 'Could not refresh the Sandbox destination.', 502);
      }
    },
  ],

  'POST /api/coinbase-fiat/simulate': [
    async ({ body, event }) => {
      const input = (body || {}) as { depositDestinationId?: string; amount?: string; paymentRail?: string; token?: string };
      const session = await requireFiatSandboxSession(event, input.token);
      if (!session) return error('Owner wallet verification is required.', 401);
      const amount = Number(input.amount ?? '100');
      if (!input.depositDestinationId || !/^depositDestination_[A-Za-z0-9-]+$/.test(input.depositDestinationId)) return error('A valid Sandbox deposit destination is required.', 400);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1000) return error('Sandbox simulation amount must be greater than $0 and no more than $1,000.', 400);
      if (input.paymentRail !== 'ach' && input.paymentRail !== 'fedwire') return error('Choose ACH or Fedwire for the Sandbox simulation.', 400);
      try {
        const destination = await coinbaseSandboxRequest('GET', '/platform/v2/deposit-destinations/' + encodeURIComponent(input.depositDestinationId));
        if (destination.status !== 'active') return error('The deposit destination must be active before simulating a deposit.', 409);
        const transfer = await coinbaseSandboxRequest('POST', '/platform/v2/simulations/deposits', {
          depositDestinationId: input.depositDestinationId,
          amount: amount.toFixed(2),
          asset: 'usd',
          paymentRail: input.paymentRail,
        });
        return json({
          transferId: String(transfer.transferId ?? ''),
          amount: amount.toFixed(2),
          asset: 'usd',
          paymentRail: input.paymentRail,
          environment: 'sandbox',
          simulated: true,
          message: 'Sandbox deposit simulation submitted. No bank transfer or real funds were moved.',
        });
      } catch (cause) {
        return error(cause instanceof Error ? cause.message : 'Sandbox deposit simulation failed.', 502);
      }
    },
  ],

  'POST /api/coinbase-fiat/webhook-subscriptions': [
    async ({ body, event }) => {
      const input = (body || {}) as { webhookUrl?: string; token?: string };
      const session = await requireFiatSandboxSession(event, input.token);
      if (!session) return error('Owner wallet verification is required.', 401);
      let parsed: URL;
      try {
        parsed = new URL(input.webhookUrl || '');
      } catch {
        return error('Enter the HTTPS webhook callback URL for this Preview app.', 400);
      }
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'api-v2.appdeploy.ai' || !parsed.pathname.endsWith('/api/webhooks/coinbase-fiat')) {
        return error('Webhook URL must be an HTTPS AppDeploy backend URL ending in /api/webhooks/coinbase-fiat.', 400);
      }
      try {
        const payload = await coinbaseSandboxRequest('POST', '/platform/v2/data/webhooks/subscriptions', {
          description: 'Merchant Treasury fiat deposit events (Sandbox)',
          eventTypes: [
            'payments.deposit_destinations.initiated',
            'payments.deposit_destinations.activated',
            'payments.deposit_destinations.deactivated',
            'payments.transfers.completed',
            'payments.transfers.failed',
          ],
          target: { url: parsed.toString() },
          isEnabled: true,
          metadata: { app: 'merchant-treasury-dashboard', environment: 'sandbox' },
        });
        const subscriptionId = String(payload.subscriptionId ?? '');
        const signingSecret = String(payload.secret ?? '');
        if (!subscriptionId || !signingSecret) return error('Coinbase created an incomplete webhook subscription response. Check the CDP dashboard before retrying.', 502);
        const credentials = await readFiatSandboxCredentials();
        const encrypted = await encryptWebhookSecret(signingSecret, credentials.apiKeySecret);
        const [existing] = await db.get<{ id: string }>(FIAT_WEBHOOK_TABLE, ['sandbox'], { consistent: true });
        const record = {
          id: 'sandbox',
          subscriptionId,
          iv: encrypted.iv,
          ciphertext: encrypted.ciphertext,
          createdAt: new Date().toISOString(),
        };
        if (existing) {
          await db.tx.update(FIAT_WEBHOOK_TABLE, [{ id: 'sandbox', record }], { patch: false });
        } else {
          await db.tx.add(FIAT_WEBHOOK_TABLE, [record]);
        }
        return json({ configured: true, subscriptionId, environment: 'sandbox' });
      } catch (cause) {
        return error(cause instanceof Error ? cause.message : 'Could not create the Sandbox webhook subscription.', 502);
      }
    },
  ],

  'POST /api/webhooks/coinbase-fiat': [
    async ({ event }) => {
      try {
        const headers = event?.headers ?? {};
        const signature = String(headers['x-webhook-signature'] ?? headers['X-Webhook-Signature'] ?? '');
        const bodyValue = typeof event?.body === 'string' ? event.body : '';
        const rawBody = event?.isBase64Encoded
          ? new TextDecoder().decode(Uint8Array.from(atob(bodyValue), char => char.charCodeAt(0)))
          : bodyValue;
        if (!signature || !rawBody) return error('Missing webhook signature or payload.', 400);
        const [webhook] = await db.get<{ id: string; iv: string; ciphertext: string }>(FIAT_WEBHOOK_TABLE, ['sandbox'], { consistent: true });
        if (!webhook) return error('Webhook subscription is not configured.', 503);
        const credentials = await readFiatSandboxCredentials();
        const signingSecret = await decryptWebhookSecret(webhook.iv, webhook.ciphertext, credentials.apiKeySecret);
        if (!(await verifyFiatWebhook(rawBody, signature, signingSecret))) return error('Invalid or expired Coinbase webhook signature.', 401);
        const payload = JSON.parse(rawBody) as Record<string, any>;
        const eventId = String(payload.eventID ?? payload.eventId ?? '');
        const eventType = String(payload.eventType ?? '');
        if (!eventId || !eventType) return error('Webhook event is missing its event ID or type.', 400);
        const [existing] = await db.get<{ id: string }>(FIAT_EVENTS_TABLE, [eventId], { consistent: true });
        if (!existing) {
          const data = payload.data ?? {};
          await db.tx.add(FIAT_EVENTS_TABLE, [{
            id: eventId,
            eventType,
            timestamp: String(payload.timestamp ?? ''),
            transferId: String(data.transferId ?? ''),
            depositDestinationId: String(data.depositDestinationId ?? data.details?.depositDestination?.id ?? ''),
            status: String(data.status ?? ''),
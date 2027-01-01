import { useEffect, useState } from 'react';
import { api } from '@appdeploy/client';
import { AlertCircle, CheckCircle2, CircleDollarSign, Landmark, LoaderCircle, LockKeyhole, RefreshCw, ShieldCheck, Webhook } from 'lucide-react';
import './CoinbaseFiatDepositsPanel.css';

type Props = { walletAuthenticated: boolean };
type FiatStatus = {
  environment: string;
  credentialsConfigured: boolean;
  ownerWalletConfigured: boolean;
  webhookConfigured: boolean;
  productionEnabled: boolean;
  businessApprovalRequired: boolean;
};
type Destination = {
  customerId: string;
  accountId: string;
  depositDestinationId: string;
  status: string;
  fiat: {
    bankName?: string;
    beneficiaryName?: string;
    routingNumber?: string;
    accountNumber?: string;
    bankAddress?: string;
    supportedRails?: string[];
    referenceCode?: string;
  };
};
const PREVIEW_WEBHOOK_URL = 'https://api-v2.appdeploy.ai/app/83fa264eb33d408493/api/webhooks/coinbase-fiat';

function messageOf(cause: unknown) {
  const value = cause as { response?: { data?: { message?: string } }; message?: string };
  return value?.response?.data?.message || value?.message || 'The Coinbase Sandbox request could not be completed.';
}

export default function CoinbaseFiatDepositsPanel({ walletAuthenticated }: Props) {
  const [status, setStatus] = useState<FiatStatus | null>(null);
  const [busy, setBusy] = useState('');
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [destination, setDestination] = useState<Destination | null>(null);
  const [transferId, setTransferId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState(PREVIEW_WEBHOOK_URL);
  const [testConsent, setTestConsent] = useState(false);
  const [form, setForm] = useState({
    firstName: 'Jane', lastName: 'Doe', email: 'jane.doe@example.com',
    phoneNumber: '+16175551212', day: '1', month: '1', year: '1987',
    line1: '500 Main St', city: 'Boston', state: 'MA', postCode: '02108',
  });

  const loadStatus = async () => {
    try {
      const result = await api.get('/api/coinbase-fiat/status');
      setStatus(result.data);
    } catch {
      setFailure('Could not read the Coinbase Fiat Deposit configuration.');
    }
  };

  useEffect(() => { void loadStatus(); }, []);

  const authToken = () => {
    const token = sessionStorage.getItem('mt-wallet-session');
    if (!token || !walletAuthenticated) throw new Error('Connect and verify the authorized owner wallet on Base Mainnet first.');
    return token;
  };
  const tokenConfig = () => ({ headers: { Authorization: 'Bearer ' + authToken() } });

  const createWebhook = async () => {
    setBusy('webhook'); setFailure(''); setNotice('');
    try {
      await api.post('/api/coinbase-fiat/webhook-subscriptions', { webhookUrl, token: authToken() });
      setNotice('Sandbox webhook subscription created and signing secret stored securely on the backend.');
      await loadStatus();
    } catch (cause) { setFailure(messageOf(cause)); }
    finally { setBusy(''); }
  };

  const createCustomer = async () => {
    setBusy('customer'); setFailure(''); setNotice('');
    try {
      const result = await api.post('/api/coinbase-fiat/customers', { ...form, testConsent, token: authToken() });
      if (!result.data.customerId) throw new Error('Coinbase did not return a customer ID.');
      setCustomerId(result.data.customerId);
      setNotice('Sandbox customer created. Coinbase custodyFiat status: ' + result.data.custodyFiatStatus + '.');
    } catch (cause) { setFailure(messageOf(cause)); }
    finally { setBusy(''); }
  };

  const refreshCustomer = async () => {
    if (!customerId) return;
    setBusy('customer-status'); setFailure('');
    try {
      const result = await api.get('/api/coinbase-fiat/customers/' + encodeURIComponent(customerId), tokenConfig());
      setNotice('Coinbase custodyFiat status: ' + result.data.custodyFiatStatus + '.');
    } catch (cause) { setFailure(messageOf(cause)); }
    finally { setBusy(''); }
  };

  const createDestination = async () => {
    if (!customerId) return;
    setBusy('destination'); setFailure(''); setNotice('');
    try {
      const result = await api.post('/api/coinbase-fiat/destinations', {
        customerId, accountName: 'Merchant Treasury Sandbox Account', token: authToken(),
      });
      setDestination(result.data);
      setNotice('Sandbox USD deposit destination created. Current status: ' + result.data.status + '.');
    } catch (cause) { setFailure(messageOf(cause)); }
    finally { setBusy(''); }
  };

  const refreshDestination = async () => {
    if (!destination) return;
    setBusy('destination-status'); setFailure('');
    try {
      const result = await api.get('/api/coinbase-fiat/destinations/' + encodeURIComponent(destination.depositDestinationId), tokenConfig());
      setDestination(current => current ? { ...current, status: result.data.status, fiat: result.data.fiat } : current);
      setNotice('Deposit destination status: ' + result.data.status + '.');
    } catch (cause) { setFailure(messageOf(cause)); }
    finally { setBusy(''); }
  };

  const simulate = async () => {
    if (!destination) return;
    setBusy('simulate'); setFailure(''); setNotice('');
    try {
      const result = await api.post('/api/coinbase-fiat/simulate', {
        depositDestinationId: destination.depositDestinationId, amount: '100.00', paymentRail: 'ach', token: authToken(),
      });
      setTransferId(result.data.transferId);
      setNotice(result.data.message);
    } catch (cause) { setFailure(messageOf(cause)); }
    finally { setBusy(''); }
  };

  const ready = Boolean(status?.credentialsConfigured && status?.ownerWalletConfigured && walletAuthenticated);

  return (
    <section className="panel fiat-panel">
      <div className="fiat-head">
        <div className="fiat-icon"><Landmark size={20} /></div>
        <div className="fiat-title">
          <span>COINBASE DEVELOPER PLATFORM · PAYMENTS</span>
          <h2>Fiat deposit destinations</h2>
          <p>ACH / Fedwire → USD → USDC · isolated Sandbox workflow</p>
        </div>
        <span className="fiat-env">SANDBOX ONLY</span>
      </div>

      <div className="fiat-grid">
        <div className="fiat-state"><span>Sandbox API keys</span><strong className={status?.credentialsConfigured ? 'fiat-ok' : 'fiat-wait'}>{status ? (status.credentialsConfigured ? 'Stored securely' : 'Not configured') : 'Checking…'}</strong></div>
        <div className="fiat-state"><span>Authorized owner wallet</span><strong className={status?.ownerWalletConfigured ? 'fiat-ok' : 'fiat-wait'}>{status ? (status.ownerWalletConfigured ? 'Allowlist stored' : 'Not configured') : 'Checking…'}</strong></div>
        <div className="fiat-state"><span>Webhook subscription</span><strong className={status?.webhookConfigured ? 'fiat-ok' : 'fiat-wait'}>{status ? (status.webhookConfigured ? 'Connected' : 'Not configured') : 'Checking…'}</strong></div>
        <div className="fiat-state"><span>Production access</span><strong className="fiat-wait">Coinbase approval required</strong></div>
      </div>

      {!status?.credentialsConfigured && <div className="fiat-callout"><LockKeyhole size={17} /><div><b>Sandbox API credentials needed</b><span>Store CDP_SANDBOX_API_KEY_ID and CDP_SANDBOX_API_KEY_SECRET in AppDeploy Preview secrets. Never paste keys into chat.</span></div></div>}
      {!status?.ownerWalletConfigured && <div className="fiat-callout"><LockKeyhole size={17} /><div><b>Owner wallet allowlist needed</b><span>Store the full authorized Base Mainnet address as CDP_FIAT_ALLOWED_WALLET in Preview secrets.</span></div></div>}
      {!walletAuthenticated && <div className="fiat-callout"><ShieldCheck size={17} /><div><b>Wallet verification required</b><span>Connect and verify the allowlisted owner wallet on Base Mainnet. This is a message signature only.</span></div></div>}

      <div className="fiat-section">
        <div className="fiat-section-title"><Webhook size={16} /><b>1 · Webhook delivery</b></div>
        <p>Subscribe before provisioning destinations so activation and transfer events are not missed.</p>
        <label>Preview callback URL<input value={webhookUrl} onChange={e => setWebhookUrl(e.target.value)} /></label>
        <button className="fiat-primary" onClick={createWebhook} disabled={!ready || busy !== '' || status?.webhookConfigured}>
          {busy === 'webhook' ? <LoaderCircle className="fiat-spin" size={15} /> : <Webhook size={15} />}
          {status?.webhookConfigured ? 'Sandbox webhook connected' : 'Create Sandbox webhook subscription'}
        </button>
      </div>

      <div className="fiat-section">
        <div className="fiat-section-title"><CircleDollarSign size={16} /><b>2 · Sandbox test customer</b></div>
        <p>Prefilled with synthetic sample data from Coinbase's quickstart. The backend supplies Coinbase's Sandbox-only test SSN; no real SSN is collected.</p>
        <div className="fiat-form-grid">
          {([
            ['firstName', 'First name'], ['lastName', 'Last name'], ['email', 'Email'], ['phoneNumber', 'Phone'],
            ['day', 'DOB day'], ['month', 'DOB month'], ['year', 'DOB year'], ['line1', 'Street'],
            ['city', 'City'], ['state', 'State'], ['postCode', 'ZIP'],
          ] as const).map(([key, label]) => (
            <label key={key}>{label}<input value={form[key]} onChange={e => setForm(current => ({ ...current, [key]: e.target.value }))} /></label>
          ))}
        </div>
        <label className="fiat-consent"><input type="checkbox" checked={testConsent} onChange={e => setTestConsent(e.target.checked)} /><span>I confirm these are synthetic test details, not real customer data, and authorize their submission to Coinbase Sandbox for this test.</span></label>
        <button className="fiat-primary" onClick={createCustomer} disabled={!ready || busy !== '' || !testConsent || !status?.webhookConfigured}>
          {busy === 'customer' ? <LoaderCircle className="fiat-spin" size={15} /> : <CircleDollarSign size={15} />}
          {busy === 'customer' ? 'Creating test customer…' : 'Create Sandbox customer'}
        </button>
        {customerId && <div className="fiat-result"><b>Customer ID</b><code>{customerId}</code><button className="fiat-secondary" onClick={refreshCustomer} disabled={busy !== ''}>{busy === 'customer-status' ? 'Checking…' : 'Refresh custodyFiat status'}</button><button className="fiat-secondary" onClick={createDestination} disabled={busy !== '' || !status?.webhookConfigured}>Create USD deposit destination</button></div>}
      </div>

      {destination && <div className="fiat-section">
        <div className="fiat-section-title"><Landmark size={16} /><b>3 · Virtual bank account</b><span className={destination.status === 'active' ? 'fiat-pill-active' : 'fiat-pill-pending'}>{destination.status.toUpperCase()}</span></div>
        <p>USD deposits convert to USDC and credit the customer's Coinbase Sandbox custodial account. These are placeholder bank details, not real funding instructions.</p>
        <div className="fiat-bank-grid">
          <div><span>Bank</span><b>{destination.fiat.bankName || 'Provisioning'}</b></div>
          <div><span>Beneficiary</span><b>{destination.fiat.beneficiaryName || 'Provisioning'}</b></div>
          <div><span>Routing number</span><b>{destination.fiat.routingNumber || '—'}</b></div>
          <div><span>Account number</span><b>{destination.fiat.accountNumber || '—'}</b></div>
          <div><span>Supported rails</span><b>{destination.fiat.supportedRails?.join(', ') || 'ACH / Fedwire'}</b></div>
          {destination.fiat.referenceCode && <div><span>Payment reference</span><b>{destination.fiat.referenceCode}</b></div>}
        </div>
        <div className="fiat-action-row">
          <button className="fiat-secondary" onClick={refreshDestination} disabled={busy !== ''}>{busy === 'destination-status' ? 'Refreshing…' : 'Refresh activation status'}</button>
          <button className="fiat-primary" onClick={simulate} disabled={busy !== '' || destination.status !== 'active'}>{busy === 'simulate' ? <LoaderCircle className="fiat-spin" size={15} /> : <RefreshCw size={15} />} Simulate $100 ACH deposit</button>
        </div>
        {transferId && <div className="fiat-result"><b>Sandbox transfer ID</b><code>{transferId}</code><span>Simulated only · no real funds moved</span></div>}
      </div>}

      {notice && <div className="fiat-message"><CheckCircle2 size={16} />{notice}</div>}
      {failure && <div className="fiat-error" role="alert"><AlertCircle size={16} />{failure}</div>}
      <div className="fiat-safety"><ShieldCheck size={16} /><span>Sandbox only. Coinbase's Sandbox does not connect to banks or move real funds. Never send money to the displayed placeholder bank details. Production requires business verification, customer KYC, active custodyFiat capability, production credentials, and a separate production webhook.</span></div>
    </section>
  );
}

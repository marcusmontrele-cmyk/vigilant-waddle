import { useEffect, useState } from 'react';
import { api } from '@appdeploy/client';
import { AlertCircle, CheckCircle2, CircleDollarSign, Landmark, LoaderCircle, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';
import './CoinbaseCustodyPanel.css';

type CustodyStatus = {
  environment: string;
  credentialsConfigured: boolean;
  ownerWalletConfigured: boolean;
  connectionStatus: string;
  businessApprovalRequired: boolean;
  readOnly: boolean;
  transfersEnabled: boolean;
};

type CustodyAccount = {
  accountId: string;
  name: string;
  type: string;
  status: string;
};

type Balance = {
  asset: string;
  amount: string;
  available: string;
  hold: string;
};

type Props = {
  walletAuthenticated: boolean;
};

function errorMessage(cause: unknown) {
  const value = cause as any;
  return value?.response?.data?.message || value?.message || 'The read-only request could not be completed.';
}

export default function CoinbaseCustodyPanel({ walletAuthenticated }: Props) {
  const [status, setStatus] = useState<CustodyStatus | null>(null);
  const [accounts, setAccounts] = useState<CustodyAccount[]>([]);
  const [balances, setBalances] = useState<Record<string, Balance[]>>({});
  const [loading, setLoading] = useState(false);
  const [loadingBalances, setLoadingBalances] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');

  const loadStatus = async () => {
    try {
      const response = await api.get('/api/coinbase-custody/status');
      setStatus(response.data);
    } catch {
      setFailure('Could not read the integration configuration.');
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const loadAccounts = async () => {
    const token = sessionStorage.getItem('mt-wallet-session');
    if (!walletAuthenticated || !token) {
      setFailure('Connect and verify a wallet on Base Mainnet before requesting live account data.');
      return;
    }
    setLoading(true);
    setFailure('');
    setMessage('');
    try {
      const response = await api.get('/api/coinbase-custody/accounts', {
        headers: { Authorization: 'Bearer ' + token },
      });
      setAccounts(response.data.accounts || []);
      setBalances({});
      setMessage(response.data.accounts?.length
        ? 'Live Coinbase custodial accounts loaded. Read-only access only.'
        : 'The Live API responded, but no linked custodial accounts were returned.');
    } catch (cause) {
      setFailure(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  };

  const loadBalances = async (account: CustodyAccount) => {
    const token = sessionStorage.getItem('mt-wallet-session');
    if (!token) {
      setFailure('Your wallet session has expired. Verify wallet ownership again.');
      return;
    }
    setLoadingBalances(account.accountId);
    setFailure('');
    try {
      const response = await api.get(
        '/api/coinbase-custody/accounts/' + encodeURIComponent(account.accountId) + '/balances',
        { headers: { Authorization: 'Bearer ' + token } }
      );
      setBalances(current => ({ ...current, [account.accountId]: response.data.balances || [] }));
    } catch (cause) {
      setFailure(errorMessage(cause));
    } finally {
      setLoadingBalances(null);
    }
  };

  return (
    <section className="panel custody-panel">
      <div className="custody-panel-head">
        <div className="custody-heading-icon"><Landmark size={20} /></div>
        <div>
          <div className="custody-eyebrow">COINBASE DEVELOPER PLATFORM</div>
          <h2>Custodial accounts</h2>
          <p>Live production connection · account and balance reads only</p>
        </div>
        <span className="custody-live-tag">LIVE</span>
      </div>

      <div className="custody-state-grid">
        <div className="custody-state-card">
          <span>API credentials</span>
          <strong className={status?.credentialsConfigured ? 'custody-state-ok' : 'custody-state-wait'}>
            {status ? (status.credentialsConfigured ? 'Stored securely' : 'Not configured') : 'Checking…'}
          </strong>
        </div>
        <div className="custody-state-card">
          <span>Business approval</span>
          <strong className="custody-state-wait">Required by Coinbase</strong>
        </div>
        <div className="custody-state-card">
          <span>Authorized owner wallet</span>
          <strong className={status?.ownerWalletConfigured ? 'custody-state-ok' : 'custody-state-wait'}>
            {status ? (status.ownerWalletConfigured ? 'Allowlist stored' : 'Not configured') : 'Checking…'}
          </strong>
        </div>
        <div className="custody-state-card">
          <span>Transfer permissions</span>
          <strong className="custody-state-ok">Disabled</strong>
        </div>
      </div>

      {!status?.credentialsConfigured && (
        <div className="custody-callout">
          <LockKeyhole size={18} />
          <div>
            <strong>Secure API credentials are needed</strong>
            <span>Store a Live CDP Secret API Key ID and Secret using the secure AppDeploy form. Never paste them into chat or browser code.</span>
          </div>
        </div>
      )}

      {!status?.ownerWalletConfigured && (
        <div className="custody-callout">
          <LockKeyhole size={18} />
          <div>
            <strong>Authorized owner wallet is needed</strong>
            <span>Store the exact Base Mainnet wallet address allowed to view this business's custodial data. Only that wallet will pass the backend access check.</span>
          </div>
        </div>
      )}

      {!walletAuthenticated && (
        <div className="custody-callout">
          <ShieldCheck size={18} />
          <div>
            <strong>Wallet verification required</strong>
            <span>Verify wallet ownership on Base Mainnet to unlock account reads. This signature does not authorize custody access or any payment.</span>
          </div>
        </div>
      )}

      <div className="custody-action-row">
        <button
          className="primary-btn"
          onClick={loadAccounts}
          disabled={loading || !status?.credentialsConfigured || !status?.ownerWalletConfigured || !walletAuthenticated}
        >
          {loading ? <LoaderCircle size={16} className="custody-spin" /> : <RefreshCw size={16} />}
          {loading ? 'Loading accounts…' : 'Load live Coinbase accounts'}
        </button>
        <span className="custody-readonly"><CheckCircle2 size={14} /> Read-only API scope</span>
      </div>

      {message && <div className="custody-message"><CheckCircle2 size={16} />{message}</div>}
      {failure && <div className="custody-error" role="alert"><AlertCircle size={16} />{failure}</div>}

      {accounts.length > 0 && (
        <div className="custody-account-list">
          <div className="custody-list-title">LINKED CUSTODIAL ACCOUNTS</div>
          {accounts.map(account => (
            <div className="custody-account" key={account.accountId}>
              <div className="custody-account-main">
                <div className="custody-account-icon"><CircleDollarSign size={18} /></div>
                <div>
                  <strong>{account.name}</strong>
                  <span>{account.type} · {account.status} · {account.accountId.slice(0, 18)}…</span>
                </div>
              </div>
              <button
                className="subtle-btn"
                onClick={() => loadBalances(account)}
                disabled={loadingBalances === account.accountId}
              >
                {loadingBalances === account.accountId ? 'Loading…' : 'View balances'}
              </button>
              {balances[account.accountId] && (
                <div className="custody-balances">
                  {balances[account.accountId].length === 0 ? (
                    <span>No balances were returned for this account.</span>
                  ) : balances[account.accountId].map((balance, index) => (
                    <div className="custody-balance-row" key={balance.asset + index}>
                      <strong>{balance.asset}</strong>
                      <span>Balance {balance.amount}</span>
                      <span>Available {balance.available}</span>
                      <span>On hold {balance.hold}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="custody-safety-note">
        <ShieldCheck size={16} />
        <span>No create-account, transfer, execute, withdrawal, or payment endpoint is enabled. Live data stays unavailable until Coinbase business approval, account linking, Live API credentials, the allowlisted owner wallet, and Base Mainnet wallet verification are complete.</span>
      </div>
    </section>
  );
}

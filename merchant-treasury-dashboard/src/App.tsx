import { useEffect, useMemo, useRef, useState } from 'react';
import { createBaseAccountSDK } from '@base-org/account';
import { api } from '@appdeploy/client';
import CoinbaseCustodyPanel from './components/CoinbaseCustodyPanel';
import CoinbaseFiatDepositsPanel from './components/CoinbaseFiatDepositsPanel';
import ReconciliationPanel from './components/ReconciliationPanel';
import { toHex } from 'viem';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Check,
  ChevronDown,
  CircleDollarSign,
  Download,
  Filter,
  LayoutDashboard,
  MoreHorizontal,
  Plus,
  Search,
  ShieldCheck,
  Wallet,
  X,
  Clock3,
  Landmark,
  RefreshCw,
  Menu,
  Sparkles,
} from 'lucide-react';

type Tx = {
  id: string;
  merchant: string;
  kind: string;
  amount: number;
  status: 'Settled' | 'Pending' | 'Review';
  date: string;
};
type Approval = {
  id: string;
  title: string;
  detail: string;
  amount: number;
  risk: string;
};

const initialTx: Tx[] = [
  {
    id: 'TX-20481',
    merchant: 'Northstar Supply Co.',
    kind: 'USDC settlement',
    amount: 18420,
    status: 'Settled',
    date: 'Today, 10:42 AM',
  },
  {
    id: 'TX-20480',
    merchant: 'Juniper Market',
    kind: 'Merchant payout',
    amount: 8750,
    status: 'Pending',
    date: 'Today, 9:18 AM',
  },
  {
    id: 'TX-20479',
    merchant: 'Atlas Coffee Group',
    kind: 'USDC payment',
    amount: 4260,
    status: 'Settled',
    date: 'Today, 8:54 AM',
  },
  {
    id: 'TX-20478',
    merchant: 'Fieldwork Studio',
    kind: 'Treasury transfer',
    amount: 12000,
    status: 'Review',
    date: 'Yesterday, 4:26 PM',
  },
  {
    id: 'TX-20477',
    merchant: 'Morrow Goods',
    kind: 'USDC settlement',
    amount: 3190,
    status: 'Settled',
    date: 'Yesterday, 2:11 PM',
  },
];

const initialApprovals: Approval[] = [
  {
    id: 'AP-031',
    title: 'Treasury rebalance',
    detail: 'Move USDC from operating to reserve',
    amount: 25000,
    risk: 'Standard',
  },
  {
    id: 'AP-030',
    title: 'Merchant payout batch',
    detail: '12 merchants · Base network',
    amount: 14850,
    risk: 'Review',
  },
];

const merchants = [
  {
    name: 'Northstar Supply Co.',
    code: 'NS',
    volume: '$82,410',
    status: 'Active',
    color: 'sage',
  },
  {
    name: 'Juniper Market',
    code: 'JM',
    volume: '$54,280',
    status: 'Active',
    color: 'blue',
  },
  {
    name: 'Atlas Coffee Group',
    code: 'AC',
    volume: '$31,920',
    status: 'Active',
    color: 'gold',
  },
  {
    name: 'Fieldwork Studio',
    code: 'FS',
    volume: '$18,640',
    status: 'Review',
    color: 'rose',
  },
];

const money = (n: number) =>
  '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 });

function App() {
  const [tab, setTab] = useState('Overview');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All activity');
  const [transactions, setTransactions] = useState<Tx[]>(() => {
    try {
      const saved = localStorage.getItem('mt-demo-transactions');
      return saved ? JSON.parse(saved) : initialTx;
    } catch {
      return initialTx;
    }
  });
  const [approvals, setApprovals] = useState<Approval[]>(() => {
    try {
      const saved = localStorage.getItem('mt-demo-approvals');
      return saved ? JSON.parse(saved) : initialApprovals;
    } catch {
      return initialApprovals;
    }
  });
  const [notice, setNotice] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [walletAddress, setWalletAddress] = useState('');
  const [walletChainId, setWalletChainId] = useState('');
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletError, setWalletError] = useState('');
  const [walletAuthenticated, setWalletAuthenticated] = useState(false);
  const walletProviderRef = useRef<any>(null);

  useEffect(() => {
    let provider: any;
    try {
      provider = createBaseAccountSDK({
        appName: 'Merchant Treasury AI',
      }).getProvider() as any;
      walletProviderRef.current = provider;
    } catch {
      return;
    }

    const clearWalletSession = () => {
      sessionStorage.removeItem('mt-wallet-session');
      setWalletAuthenticated(false);
    };
    const handleAccountsChanged = (accounts: unknown) => {
      clearWalletSession();
      setWalletAddress(
        Array.isArray(accounts) && typeof accounts[0] === 'string'
          ? accounts[0]
          : ''
      );
    };
    const handleChainChanged = (chainId: unknown) => {
      clearWalletSession();
      setWalletChainId(String(chainId ?? ''));
    };
    const handleDisconnect = () => {
      clearWalletSession();
      setWalletAddress('');
      setWalletChainId('');
    };
    const restoreConnection = async () => {
      try {
        const accounts = await provider.request({ method: 'eth_accounts' });
        handleAccountsChanged(accounts);
        const chainId = await provider.request({ method: 'eth_chainId' });
        handleChainChanged(chainId);
      } catch {
        // Wallet access is optional until the user connects.
      }
    };

    provider.on?.('accountsChanged', handleAccountsChanged);
    provider.on?.('chainChanged', handleChainChanged);
    provider.on?.('disconnect', handleDisconnect);
    void restoreConnection();

    return () => {
      provider.removeListener?.('accountsChanged', handleAccountsChanged);
      provider.removeListener?.('chainChanged', handleChainChanged);
      provider.removeListener?.('disconnect', handleDisconnect);
    };
  }, []);

  const connectWallet = async () => {
    setWalletBusy(true);
    setWalletError('');
    try {
      const provider =
        walletProviderRef.current ??
        (createBaseAccountSDK({
          appName: 'Merchant Treasury AI',
        }).getProvider() as any);
      walletProviderRef.current = provider;
      const accounts = await provider.request({
        method: 'eth_requestAccounts',
      });
      if (!Array.isArray(accounts) || typeof accounts[0] !== 'string') {
        throw new Error('No wallet account was returned.');
      }
      setWalletAddress(accounts[0]);
      const chainId = await provider.request({ method: 'eth_chainId' });
      setWalletChainId(String(chainId ?? ''));
    } catch (error) {
      setWalletError(
        error instanceof Error
          ? error.message
          : 'Wallet connection was not completed.'
      );
    } finally {
      setWalletBusy(false);
    }
  };

  const authenticateWallet = async () => {
    if (!walletAddress || !walletChainId) {
      setWalletError('Connect your Coinbase Wallet first.');
      return;
    }
    setWalletBusy(true);
    setWalletError('');
    try {
      const chainId = Number.parseInt(walletChainId, 16);
      const challengeResponse = await api.post('/api/wallet-auth/nonce', {
        address: walletAddress,
        chainId,
      });
      const challenge = challengeResponse.data;
      const signature = await walletProviderRef.current.request({
        method: 'personal_sign',
        params: [toHex(challenge.message), walletAddress],
      });
      const verificationResponse = await api.post('/api/wallet-auth/verify', {
        nonceId: challenge.nonceId,
        address: walletAddress,
        chainId,
        signature,
      });
      const result = verificationResponse.data;
      sessionStorage.setItem('mt-wallet-session', result.token);
      setWalletAuthenticated(true);
      setNotice('Coinbase Wallet ownership verified. No funds moved.');
    } catch (error) {
      setWalletAuthenticated(false);
      setWalletError(
        error instanceof Error ? error.message : 'Wallet authentication was not completed.'
      );
    } finally {
      setWalletBusy(false);
    }
  };

  const signOutWallet = async () => {
    const token = sessionStorage.getItem('mt-wallet-session');
    try {
      if (token) await api.post('/api/wallet-auth/logout', { token });
    } catch {
      // Clear the local session even if the server session has already expired.
    }
    sessionStorage.removeItem('mt-wallet-session');
    setWalletAuthenticated(false);
    setNotice('Wallet session ended.');
  };

  const filtered = useMemo(
    () =>
      transactions.filter(
        t =>
          (t.merchant.toLowerCase().includes(query.toLowerCase()) ||
            t.id.toLowerCase().includes(query.toLowerCase())) &&
          (filter === 'All activity' || t.status === filter)
      ),
    [transactions, query, filter]
  );

  const saveApprovals = (next: Approval[]) => {
    setApprovals(next);
    localStorage.setItem('mt-demo-approvals', JSON.stringify(next));
  };
  const decide = (id: string, decision: 'approved' | 'declined') => {
    const item = approvals.find(a => a.id === id);
    saveApprovals(approvals.filter(a => a.id !== id));
    setNotice(
      `${item?.title ?? 'Request'} ${decision} in this demo workspace. No funds moved.`
    );
  };
  const exportCsv = () => {
    const rows = [
      ['Transaction ID', 'Merchant', 'Type', 'Amount USD', 'Status', 'Date'],
      ...filtered.map(t => [
        t.id,
        t.merchant,
        t.kind,
        String(t.amount),
        t.status,
        t.date,
      ]),
    ];
    const csv = rows
      .map(row =>
        row
          .map(cell => '"' + String(cell).replaceAll('"', '""') + '"')
          .join(',')
      )
      .join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'merchant-treasury-activity.csv';
    a.click();
    URL.revokeObjectURL(url);
    setNotice('Activity CSV exported.');
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <span>m</span>
          </div>
          <div>
            <b>MERCHANT</b>
            <small>TREASURY OFFICE</small>
          </div>
        </div>
        <div className="workspace">
          <div className="workspace-icon">MT</div>
          <div>
            <strong>Merchant Treasury</strong>
            <small>Demo workspace</small>
          </div>
          <ChevronDown size={15} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        {[
          { name: 'Overview', icon: LayoutDashboard },
          { name: 'Transactions', icon: Activity },
          { name: 'Reconciliation', icon: ShieldCheck },
          { name: 'Merchants', icon: Landmark },
          { name: 'Treasury', icon: Wallet },
          { name: 'Custody', icon: ShieldCheck },
        ].map(item => (
          <button
            key={item.name}
            className={tab === item.name ? 'nav-item active' : 'nav-item'}
            onClick={() => setTab(item.name)}
          >
            <item.icon size={17} />
            {item.name}
            {item.name === 'Transactions' && (
              <span className="nav-count">5</span>
            )}
          </button>
        ))}
        <div className="nav-label nav-label-lower">CONTROL</div>
        <button className="nav-item" onClick={() => setTab('Approvals')}>
          <ShieldCheck size={17} />
          Approvals
          {approvals.length > 0 && (
            <span className="nav-count alert">{approvals.length}</span>
          )}
        </button>
        <button
          className="nav-item"
          onClick={() =>
            setNotice('Settings are a preview-only area in this demo.')
          }
        >
          <MoreHorizontal size={17} />
          Settings
        </button>
        <div className="sidebar-bottom">
          <div className="secure-line">
            <span className="pulse-dot" /> Approval controls enabled
          </div>
          <div className="profile">
            <div className="avatar">MO</div>
            <div>
              <strong>Merchant operator</strong>
              <small>Workspace owner</small>
            </div>
            <MoreHorizontal size={16} />
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="crumb">
            <span>Workspace</span>
            <b>/</b>
            {tab}
          </div>
          <div className="top-actions">
            <span className="demo-pill">
              <span /> {tab === 'Custody' ? 'LIVE READ ONLY' : 'DEMO DATA'}
            </span>
            <button
              className="icon-button"
              aria-label="Notifications"
              onClick={() => setNotice('You are all caught up.')}
            >
              <Bell size={18} />
            </button>
            <div className="top-avatar">MO</div>
          </div>
        </header>
        <div className="content">
          <div className="welcome-row">
            <div>
              <div className="eyebrow">
                TUESDAY, DECEMBER 29, 2026{' '}
                <span className="eyebrow-dot">•</span> BASE NETWORK
              </div>
              <h1>{tab === 'Overview' ? 'Treasury overview' : tab}</h1>
              <p className="subhead">
                {tab === 'Overview'
                  ? 'A clear view of your merchant money movement.'
                  : tab === 'Approvals'
                    ? 'Review every action before it moves funds.'
                    : `Monitor your ${tab.toLowerCase()} across the demo workspace.`}
              </p>
            </div>
            <button
              className="primary-btn"
              onClick={() =>
                setNotice(
                  'Connect a verified data source to create live transactions.'
                )
              }
            >
              <Plus size={16} /> New action
            </button>
          </div>

          <div className="notice-banner">
            <div className="notice-icon">
              <ShieldCheck size={17} />
            </div>
            <div>
              <strong>Approval-first treasury</strong>
              <span>
                Actions stay in review until an operator approves them. This
                workspace uses sample data only.
              </span>
            </div>
            <button onClick={() => setTab('Approvals')}>
              Review queue <ArrowUpRight size={14} />
            </button>
          </div>

          <section className="wallet-connect-panel" aria-label="Coinbase Wallet connection">
            <div className="wallet-connect-heading">
              <div className="wallet-connect-icon">
                <Wallet size={19} />
              </div>
              <div>
                <h2>Coinbase Wallet</h2>
                <p>Connect your self-custody wallet to Merchant Treasury AI.</p>
              </div>
              <span className={walletAuthenticated ? 'status settled' : 'status pending'}>
                {walletAuthenticated ? 'Authenticated' : walletAddress ? 'Connected' : 'Not connected'}
              </span>
            </div>
            <div className="wallet-connect-details">
              {walletAddress ? (
                <>
                  <div>
                    <small>Public wallet address</small>
                    <code title={walletAddress}>
                      {walletAddress.slice(0, 8)}…{walletAddress.slice(-6)}
                    </code>
                  </div>
                  <div>
                    <small>Network</small>
                    <strong>
                      {walletChainId === '0x2105'
                        ? 'Base Mainnet'
                        : walletChainId === '0x14a34'
                          ? 'Base Sepolia'
                          : walletChainId
                            ? `Chain ${Number.parseInt(walletChainId, 16)}`
                            : 'Detecting…'}
                    </strong>
                  </div>
                </>
              ) : (
                <p>Connect to display your wallet address and active network.</p>
              )}
              {!walletAddress ? (
                <button className="primary-btn" onClick={connectWallet} disabled={walletBusy}>
                  <Wallet size={15} />
                  {walletBusy ? 'Connecting…' : 'Connect Coinbase Wallet'}
                </button>
              ) : walletAuthenticated ? (
                <button className="primary-btn" onClick={signOutWallet} disabled={walletBusy}>
                  <Check size={15} /> Sign out wallet
                </button>
              ) : (
                <button className="primary-btn" onClick={authenticateWallet} disabled={walletBusy}>
                  <ShieldCheck size={15} />
                  {walletBusy ? 'Verifying…' : 'Verify wallet ownership'}
                </button>
              )}
            </div>
            {walletError && (
              <p className="wallet-connect-error" role="alert">
                {walletError}
              </p>
            )}
            <p className="wallet-connect-note">
              Wallet verification asks you to sign a one-time message proving address ownership.
              It never requests a transaction, token approval, transfer, or spending permission.
              All payments and treasury movements remain subject to explicit operator approval.
            </p>
          </section>

          {tab === 'Overview' || tab === 'Treasury' ? (
            <>
              <section className="metric-grid">
                <div className="metric-card featured">
                  <div className="metric-top">
                    <span>Portfolio balance</span>
                    <Wallet size={17} />
                  </div>
                  <div className="metric-value">
                    $248,590<span className="metric-unit">.00</span>
                  </div>
                  <div className="metric-foot">
                    <span className="trend">
                      <ArrowUpRight size={13} /> 8.4%
                    </span>
                    <span>vs. prior 30 days</span>
                  </div>
                  <div className="sparkline">
                    <svg viewBox="0 0 280 48" preserveAspectRatio="none">
                      <path
                        d="M0 38 C18 37 22 30 40 32 S66 39 84 26 S110 27 128 22 S150 30 169 18 S193 23 211 12 S239 18 255 8 S270 10 280 3"
                        fill="none"
                        stroke="#a8e3c5"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>
                </div>
                <div className="metric-card">
                  <div className="metric-top">
                    <span>USDC available</span>
                    <CircleDollarSign size={17} />
                  </div>
                  <div className="metric-value">$186,420</div>
                  <div className="metric-foot">
                    <span className="metric-muted">75.0% of portfolio</span>
                  </div>
                  <div className="mini-bar">
                    <span style={{ width: '75%' }} />
                  </div>
                  <div className="metric-caption">Operating + reserve</div>
                </div>
                <div className="metric-card">
                  <div className="metric-top">
                    <span>Settled this month</span>
                    <ArrowDownLeft size={17} />
                  </div>
                  <div className="metric-value">$92,840</div>
                  <div className="metric-foot">
                    <span className="trend">
                      <ArrowUpRight size={13} /> 12.6%
                    </span>
                    <span>vs. last month</span>
                  </div>
                  <div className="metric-caption">Across 4 merchants</div>
                </div>
                <div className="metric-card">
                  <div className="metric-top">
                    <span>Awaiting approval</span>
                    <Clock3 size={17} />
                  </div>
                  <div className="metric-value">{approvals.length}</div>
                  <div className="metric-foot">
                    <span className="pending-text">Needs your review</span>
                  </div>
                  <button
                    className="text-link"
                    onClick={() => setTab('Approvals')}
                  >
                    Open approval queue <ArrowUpRight size={13} />
                  </button>
                </div>
              </section>

              <section className="middle-grid">
                <div className="panel balance-panel">
                  <div className="panel-head">
                    <div>
                      <h2>Asset allocation</h2>
                      <p>Illustrative treasury composition</p>
                    </div>
                    <button
                      className="subtle-btn"
                      onClick={() => setTab('Treasury')}
                    >
                      View treasury <ArrowUpRight size={14} />
                    </button>
                  </div>
                  <div className="allocation-layout">
                    <div className="donut-wrap">
                      <svg viewBox="0 0 160 160" className="donut">
                        <circle
                          cx="80"
                          cy="80"
                          r="58"
                          fill="none"
                          stroke="#28352f"
                          strokeWidth="17"
                        />
                        <circle
                          cx="80"
                          cy="80"
                          r="58"
                          fill="none"
                          stroke="#9bd8b8"
                          strokeWidth="17"
                          strokeDasharray="273 365"
                          strokeDashoffset="0"
                          transform="rotate(-90 80 80)"
                        />
                        <circle
                          cx="80"
                          cy="80"
                          r="58"
                          fill="none"
                          stroke="#d5a85f"
                          strokeWidth="17"
                          strokeDasharray="55 365"
                          strokeDashoffset="-273"
                          transform="rotate(-90 80 80)"
                        />
                        <circle
                          cx="80"
                          cy="80"
                          r="58"
                          fill="none"
                          stroke="#7e9eaf"
                          strokeWidth="17"
                          strokeDasharray="37 365"
                          strokeDashoffset="-328"
                          transform="rotate(-90 80 80)"
                        />
                      </svg>
                      <div className="donut-center">
                        <b>100%</b>
                        <span>allocated</span>
                      </div>
                    </div>
                    <div className="legend">
                      <div>
                        <i className="swatch mint" />
                        <span>USDC</span>
                        <b>75%</b>
                      </div>
                      <div>
                        <i className="swatch amber" />
                        <span>ETH</span>
                        <b>15%</b>
                      </div>
                      <div>
                        <i className="swatch blue" />
                        <span>Other</span>
                        <b>10%</b>
                      </div>
                      <div className="legend-total">
                        <span>Total value</span>
                        <b>$248,590</b>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="panel approvals-panel">
                  <div className="panel-head">
                    <div>
                      <h2>Approval queue</h2>
                      <p>Nothing moves without a decision</p>
                    </div>
                    <span className="queue-count">{approvals.length} OPEN</span>
                  </div>
                  {approvals.length === 0 ? (
                    <div className="empty-state">
                      <Check size={20} />
                      <strong>Queue is clear</strong>
                      <span>No pending actions.</span>
                    </div>
                  ) : (
                    approvals.slice(0, 2).map(a => (
                      <div className="approval-item" key={a.id}>
                        <div className="approval-symbol">
                          <ShieldCheck size={17} />
                        </div>
                        <div className="approval-info">
                          <strong>{a.title}</strong>
                          <span>{a.detail}</span>
                          <small>
                            {a.id} · {a.risk} review
                          </small>
                        </div>
                        <div className="approval-side">
                          <b>{money(a.amount)}</b>
                          <div>
                            <button
                              className="approve-btn"
                              onClick={() => decide(a.id, 'approved')}
                              aria-label={`Approve ${a.title}`}
                            >
                              <Check size={14} />
                            </button>
                            <button
                              className="decline-btn"
                              onClick={() => decide(a.id, 'declined')}
                              aria-label={`Decline ${a.title}`}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                  <button
                    className="full-link"
                    onClick={() => setTab('Approvals')}
                  >
                    View all approvals <ArrowUpRight size={14} />
                  </button>
                </div>
              </section>
            </>
          ) : null}

          {tab === 'Custody' && (
            <>
              <CoinbaseCustodyPanel walletAuthenticated={walletAuthenticated} />
              <CoinbaseFiatDepositsPanel walletAuthenticated={walletAuthenticated} />
            </>
          )}

          {tab === 'Merchants' && (
            <section className="panel table-panel">
              <div className="panel-head">
                <div>
                  <h2>Merchant directory</h2>
                  <p>4 connected merchant profiles · sample records</p>
                </div>
                <button
                  className="subtle-btn"
                  onClick={() =>
                    setNotice(
                      'Live merchant onboarding is not connected in this demo.'
                    )
                  }
                >
                  {' '}
                  <Plus size={14} /> Add merchant
                </button>
              </div>
              {merchants.map(m => (
                <div className="merchant-row" key={m.name}>
                  <div className={`merchant-avatar ${m.color}`}>{m.code}</div>
                  <div className="merchant-name">
                    <strong>{m.name}</strong>
                    <span>Merchant account</span>
                  </div>
                  <b>{m.volume}</b>
                  <span
                    className={
                      m.status === 'Active' ? 'status settled' : 'status review'
                    }
                  >
                    {m.status}
                  </span>
                </div>
              ))}
            </section>
          )}

          {tab === 'Approvals' && (
            <section className="panel table-panel">
              <div className="panel-head">
                <div>
                  <h2>Pending decisions</h2>
                  <p>Approve or decline each request explicitly.</p>
                </div>
                <span className="queue-count">{approvals.length} OPEN</span>
              </div>
              {approvals.length === 0 ? (
                <div className="empty-state">
                  <Check size={20} />
                  <strong>All caught up</strong>
                  <span>There are no pending approvals.</span>
                </div>
              ) : (
                approvals.map(a => (
                  <div className="approval-item expanded" key={a.id}>
                    <div className="approval-symbol">
                      <ShieldCheck size={17} />
                    </div>
                    <div className="approval-info">
                      <strong>{a.title}</strong>
                      <span>{a.detail}</span>
                      <small>
                        {a.id} · {a.risk} review
                      </small>
                    </div>
                    <div className="approval-side">
                      <b>{money(a.amount)}</b>
                      <div>
                        <button
                          className="approve-btn"
                          onClick={() => decide(a.id, 'approved')}
                        >
                          <Check size={14} /> Approve
                        </button>
                        <button
                          className="decline-btn"
                          onClick={() => decide(a.id, 'declined')}
                        >
                          <X size={14} /> Decline
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </section>
          )}

          {(tab === 'Overview' || tab === 'Transactions') && (
            <section className="panel activity-panel">
              <div className="panel-head activity-head">
                <div>
                  <h2>Recent activity</h2>
                  <p>Latest money movement across your merchants</p>
                </div>
                <div className="table-actions">
                  <div className="search-box">
                    <Search size={15} />
                    <input
                      aria-label="Search transactions"
                      placeholder="Search activity"
                      value={query}
                      onChange={e => setQuery(e.target.value)}
                    />
                  </div>
                  <select
                    aria-label="Filter by status"
                    value={filter}
                    onChange={e => setFilter(e.target.value)}
                  >
                    <option>All activity</option>
                    <option>Settled</option>
                    <option>Pending</option>
                    <option>Review</option>
                  </select>
                  <button className="export-btn" onClick={exportCsv}>
                    <Download size={14} /> Export
                  </button>
                </div>
              </div>
              <div className="tx-table">
                <div className="tx-head">
                  <span>TRANSACTION</span>
                  <span>TYPE</span>
                  <span>AMOUNT</span>
                  <span>STATUS</span>
                  <span>DATE</span>
                </div>
                {filtered.slice(0, showAll ? 10 : 5).map(t => (
                  <div className="tx-row" key={t.id}>
                    <div className="tx-merchant">
                      <div className="tx-icon">
                        <ArrowDownLeft size={15} />
                      </div>
                      <div>
                        <strong>{t.merchant}</strong>
                        <small>{t.id}</small>
                      </div>
                    </div>
                    <span className="tx-kind">{t.kind}</span>
                    <b>{money(t.amount)}</b>
                    <span className={`status ${t.status.toLowerCase()}`}>
                      {t.status}
                    </span>
                    <small className="tx-date">{t.date}</small>
                  </div>
                ))}
                {filtered.length === 0 && (
                  <div className="empty-state">
                    No activity matches this search.
                  </div>
                )}
              </div>
              <button
                className="full-link"
                onClick={() => setShowAll(!showAll)}
              >
                {showAll ? 'Show less' : 'View activity'}{' '}
                <ArrowUpRight size={14} />
              </button>
            </section>
          )}

          {tab === 'Reconciliation' && <ReconciliationPanel walletAuthenticated={walletAuthenticated} />}

          <footer className="footer">
            <span>
              <ShieldCheck size={14} /> Approval controls are enabled
            </span>
            <span>
              Merchant Treasury Dashboard <i>·</i> Demo environment
            </span>
          </footer>
        </div>
      </main>
      {notice && (
        <div className="toast" role="status">
          <Check size={16} />
          {notice}
          <button onClick={() => setNotice('')} aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
export default App;

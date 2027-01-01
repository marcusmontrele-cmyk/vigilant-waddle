import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@appdeploy/client';
import { AlertCircle, CheckCircle2, FileUp, RefreshCw, ShieldCheck, UploadCloud } from 'lucide-react';
import './ReconciliationPanel.css';

type Tx = {
  id: string;
  merchant: string;
  kind: string;
  amount: number;
  status: 'Settled' | 'Pending' | 'Review';
  date: string;
  importedAt?: number;
};

type Props = { walletAuthenticated: boolean };

const headers = ['Transaction ID', 'Merchant', 'Type', 'Amount USD', 'Status', 'Date'];

function parseCsv(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"' && quoted && source[i + 1] === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some(value => value.length)) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(value => value.length)) rows.push(row);
  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  return rows;
}

function messageOf(cause: unknown) {
  const value = cause as { response?: { data?: { message?: string } }; message?: string };
  return value?.response?.data?.message || value?.message || 'The reconciliation request failed.';
}

export default function ReconciliationPanel({ walletAuthenticated }: Props) {
  const [transactions, setTransactions] = useState<Tx[]>([]);
  const [csvText, setCsvText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [duplicates, setDuplicates] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const token = () => sessionStorage.getItem('mt-wallet-session') || '';

  const load = async () => {
    const auth = token();
    if (!walletAuthenticated || !auth) return;
    setBusy(true); setFailure('');
    try {
      const result = await api.get('/api/reconciliation/transactions', { headers: { Authorization: 'Bearer ' + auth } });
      setTransactions(Array.isArray(result.data.transactions) ? result.data.transactions : []);
    } catch (cause) { setFailure(messageOf(cause)); }
    finally { setBusy(false); }
  };

  useEffect(() => { void load(); }, [walletAuthenticated]);

  const totals = useMemo(() => transactions.reduce((sum, item) => {
    sum.total += item.amount;
    if (item.status === 'Settled') sum.settled += item.amount;
    if (item.status === 'Pending') sum.pending += item.amount;
    if (item.status === 'Review') sum.review += item.amount;
    return sum;
  }, { total: 0, settled: 0, pending: 0, review: 0 }), [transactions]);

  const importCsv = async () => {
    setFailure(''); setNotice('');
    if (!walletAuthenticated || !token()) { setFailure('Connect and verify the authorized owner wallet on Base Mainnet first.'); return; }
    if (csvText.length > 1024 * 1024) { setFailure('CSV must be smaller than 1 MB.'); return; }
    setBusy(true);
    try {
      const parsed = parseCsv(csvText.replace(/^\uFEFF/, ''));
      if (parsed.length < 2) throw new Error('Add a header row and at least one transaction.');
      if (headers.some((header, i) => parsed[0][i] !== header) || parsed[0].length !== headers.length) {
        throw new Error('CSV headers must be: ' + headers.join(', ') + '.');
      }
      if (parsed.length > 101) throw new Error('Import is limited to 100 transaction rows at a time.');
      const seen = new Set<string>();
      let duplicateCount = 0;
      const rows: Tx[] = parsed.slice(1).map((values, index) => {
        if (values.length !== headers.length) throw new Error('Row ' + (index + 2) + ' must contain six columns.');
        const [id, merchant, kind, amountText, status, date] = values;
        const amount = Number(amountText);
        if (!/^[A-Za-z0-9._:-]{1,100}$/.test(id)) throw new Error('Row ' + (index + 2) + ' has an invalid transaction ID.');
        if (!merchant || !kind || !date || !Number.isFinite(amount) || amount <= 0) throw new Error('Row ' + (index + 2) + ' has missing fields or an invalid positive amount.');
        if (!['Settled', 'Pending', 'Review'].includes(status)) throw new Error('Row ' + (index + 2) + ' has an unsupported status.');
        if (seen.has(id)) { duplicateCount++; return null as unknown as Tx; }
        seen.add(id);
        return { id, merchant, kind, amount, status: status as Tx['status'], date };
      }).filter(Boolean);
      if (!rows.length) throw new Error('No unique transaction rows were found.');
      const result = await api.post('/api/reconciliation/import', { token: token(), transactions: rows });
      setDuplicates(duplicateCount);
      setNotice(result.data.message || (rows.length + ' transaction rows saved to your private reconciliation ledger.'));
      setCsvText('');
      if (fileRef.current) fileRef.current.value = '';
      await load();
    } catch (cause) { setFailure(messageOf(cause)); }
    finally { setBusy(false); }
  };

  const readFile = async (file?: File) => {
    if (!file) return;
    if (file.size > 1024 * 1024) { setFailure('CSV must be smaller than 1 MB.'); return; }
    try { setCsvText(await file.text()); setFailure(''); setNotice('CSV loaded locally. Review it, then import to the verified owner ledger.'); }
    catch { setFailure('Could not read this file. Choose a valid CSV file.'); }
  };

  const money = (value: number) => '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <section className="panel reconciliation-panel">
      <div className="recon-heading">
        <div className="recon-icon"><ShieldCheck size={20} /></div>
        <div><span className="recon-kicker">OWNER-PRIVATE LEDGER</span><h2>Transaction reconciliation</h2><p>Import a transaction source file, validate it, and retain an auditable owner-scoped record.</p></div>
        <button className="recon-refresh" onClick={load} disabled={!walletAuthenticated || busy}><RefreshCw size={15} /> Refresh</button>
      </div>

      {!walletAuthenticated && <div className="recon-callout"><AlertCircle size={18} /><div><b>Owner verification required</b><span>Connect and verify the authorized wallet on Base Mainnet. Reconciliation records are stored in a wallet-specific private ledger.</span></div></div>}

      <div className="recon-metrics">
        <div><span>Recorded volume</span><strong>{money(totals.total)}</strong></div>
        <div><span>Source status: settled</span><strong>{money(totals.settled)}</strong></div>
        <div><span>Pending</span><strong>{money(totals.pending)}</strong></div>
        <div><span>Review queue</span><strong>{money(totals.review)}</strong></div>
      </div>

      <div className="recon-import">
        <div className="recon-import-title"><FileUp size={17} /><b>Import transaction CSV</b><span>Up to 100 rows · 1 MB max</span></div>
        <p>Required columns: Transaction ID, Merchant, Type, Amount USD, Status, Date. Existing transaction IDs are updated rather than duplicated.</p>
        <label className="recon-file"><UploadCloud size={17} /> Choose CSV file<input ref={fileRef} type="file" accept=".csv,text/csv" onChange={event => void readFile(event.target.files?.[0])} /></label>
        <textarea aria-label="CSV contents" value={csvText} onChange={event => setCsvText(event.target.value)} placeholder={'Or paste CSV here…\nTransaction ID,Merchant,Type,Amount USD,Status,Date'} rows={5} />
        <button className="recon-primary" onClick={importCsv} disabled={!walletAuthenticated || busy || !csvText.trim()}>{busy ? 'Saving…' : 'Validate and import to private ledger'}</button>
      </div>

      {notice && <div className="recon-notice"><CheckCircle2 size={16} />{notice}{duplicates > 0 ? ' Duplicate rows skipped: ' + duplicates + '.' : ''}</div>}
      {failure && <div className="recon-error" role="alert"><AlertCircle size={16} />{failure}</div>}

      <div className="recon-ledger-head"><div><h3>Imported source activity</h3><p>{transactions.length} records · most recent imports first</p></div><span className="recon-tag">SOURCE DATA</span></div>
      {busy && transactions.length === 0 ? <p className="recon-empty">Loading private ledger…</p> : transactions.length === 0 ? <p className="recon-empty">No transactions imported yet. Upload your merchant activity CSV to begin.</p> : (
        <div className="recon-table-wrap"><table className="recon-table"><thead><tr><th>Transaction</th><th>Merchant / Type</th><th>Amount</th><th>Source status</th><th>External evidence</th></tr></thead><tbody>
          {transactions.map(item => <tr key={item.id}><td><b>{item.id}</b><small>{item.date}</small></td><td>{item.merchant}<small>{item.kind}</small></td><td>{money(item.amount)}</td><td><span className={'recon-status ' + item.status.toLowerCase()}>{item.status}</span></td><td><span className="recon-evidence">Not provided</span></td></tr>)}
        </tbody></table></div>
      )}
      <div className="recon-disclaimer">A CSV import confirms only what the source file reports. It does not prove settlement against a bank statement, blockchain transaction, or Coinbase account. External evidence must be connected or reviewed before marking a transaction fully reconciled.</div>
    </section>
  );
}

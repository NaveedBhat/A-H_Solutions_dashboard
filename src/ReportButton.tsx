import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Download } from 'lucide-react';
import type { Staff } from '../shared/domain';
import { downloadFullReport, downloadReport, fullReportKeys, type ReportKey } from './reports';

/** The same "Download CSV" button on every page. It saves the whole page's data, not only the rows on screen. */
export function ReportButton({ user, report, label = 'Download CSV', className = 'button' }: { user: User; report: ReportKey; label?: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run() {
    setBusy(true); setError('');
    try { await downloadReport(user, report); } catch (failure) { setError((failure as Error).message || 'The report could not be prepared.'); } finally { setBusy(false); }
  }
  return <>
    <button type="button" className={className} disabled={busy} onClick={() => void run()} title="Saves every record of this page as a CSV file that opens in Excel">
      <Download size={16} aria-hidden="true"/> {busy ? 'Preparing…' : label}
    </button>
    {error && <span className="report-error" role="alert">{error}</span>}
  </>;
}

/** Overview: every report the person can see, as one ZIP with a CSV per page and a README. */
export function FullReportButton({ user, staff, held }: { user: User; staff: Staff; held: readonly string[] }) {
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const count = fullReportKeys(staff, held).length;
  if (!count) return null;
  async function run() {
    setError(''); setMessage(''); setProgress('Preparing…');
    try {
      const done = await downloadFullReport(user, staff, held, (finished, total, title) => setProgress(`${title} (${Math.min(finished + 1, total)} of ${total})`));
      setMessage(`Saved ${done.files} reports (${done.rows.toLocaleString('en-IN')} rows) in one ZIP.`);
    } catch (failure) { setError((failure as Error).message || 'The report could not be prepared.'); } finally { setProgress(null); }
  }
  return <div className="ov-report-actions">
    <button type="button" className="button ov-report" disabled={progress !== null} onClick={() => void run()}
      title="One ZIP with a CSV for every page you can see, plus a README. Contains personal and payroll data: store it safely.">
      <Download size={15} aria-hidden="true"/> {progress ?? 'Download full report (ZIP)'}
    </button>
    {message && <span className="report-note" role="status">{message}</span>}
    {error && <span className="report-error" role="alert">{error}</span>}
  </div>;
}

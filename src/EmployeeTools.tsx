import { useState, type ChangeEvent } from 'react';
import type { User } from 'firebase/auth';
import { ChevronDown, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { employeeSchema, type Employee } from '../shared/domain';
import { api } from './client';
import { downloadCsv, parseCsv } from './csv';
import { ReportButton } from './ReportButton';

const heading = ['Employee ID', 'Name', 'Job title', 'Department', 'Location', 'Manager', 'Project', 'Joining date (YYYY-MM-DD)', 'Status',
  'Pay model (fixed or target)', 'Base salary per month (INR)', 'Housing per month (INR)', 'Other allowances per month (INR)', 'Incentive per month (INR)', 'Monthly target (activations)'];
const rupees = (paise: number) => String(paise / 100);
const toPaise = (value: string) => Math.round(Number(value.replace(/,/g, '').trim() || '0') * 100);

function rowOf(employee: Employee) {
  const pay = employee.compensation;
  return [employee.code, employee.name, employee.title, employee.department, employee.location, employee.manager, employee.project, employee.joiningDate, employee.status,
    pay.model, rupees(pay.base), pay.model === 'fixed' ? rupees(pay.housing) : '', pay.model === 'fixed' ? rupees(pay.allowances) : '',
    pay.model === 'target' ? rupees(pay.incentive) : '', pay.model === 'target' ? String(pay.monthlyTarget) : ''];
}

function employeeFrom(cells: string[]) {
  const [code, name, title, department, location, manager, project, joiningDate, status, model, base, housing, allowances, incentive, target] = cells.map(cell => cell.trim());
  const pay = (model || 'fixed').toLowerCase() === 'target'
    ? { model: 'target', base: toPaise(base), incentive: toPaise(incentive), monthlyTarget: Number(target) }
    : { model: 'fixed', base: toPaise(base), housing: toPaise(housing), allowances: toPaise(allowances) };
  return employeeSchema.safeParse({ code, name, title, department, location, manager, project, joiningDate, status: status || 'Active', compensation: pay });
}

type Checked = { line: number; code: string; fields?: ReturnType<typeof employeeSchema.parse>; problem?: string };

/** Export the whole directory, or add many employees at once from a spreadsheet saved as CSV. */
export function EmployeeTools({ user, onChanged }: { user: User; onChanged: () => Promise<void> }) {
  const [rows, setRows] = useState<Checked[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function template() {
    downloadCsv('AH-employee-import-template.csv', [heading, ['EXAMPLE-001', 'Full name', 'Operations Associate', 'Operations', 'Srinagar', 'Manager name', 'Project name', '2026-01-05', 'Active', 'fixed', '20000', '5000', '3000', '', '']]);
  }
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = '';
    setMessage(''); setError('');
    if (!file) return;
    if (file.size > 1_000_000) { setError('That file is too large. Import up to 500 employees at a time.'); return; }
    const [first, ...body] = parseCsv(await file.text());
    if (!first || first.length < 9 || body.length === 0) { setError('The file has no employee rows. Download the template and keep its first row.'); return; }
    if (body.length > 500) { setError('Import up to 500 employees at a time. Split the file and import it in parts.'); return; }
    const seen = new Set<string>();
    setRows(body.map((cells, index): Checked => {
      const parsed = employeeFrom(cells);
      const code = (cells[0] ?? '').trim().toUpperCase();
      if (!parsed.success) return { line: index + 2, code, problem: parsed.error.issues[0].path.join(' ') + ': ' + parsed.error.issues[0].message };
      if (seen.has(code)) return { line: index + 2, code, problem: 'Employee ID appears twice in this file.' };
      seen.add(code);
      return { line: index + 2, code, fields: parsed.data };
    }));
  }
  async function importAll() {
    if (!rows) return;
    setBusy(true); setError('');
    const results: Checked[] = [];
    let added = 0;
    for (const row of rows) {
      if (!row.fields) { results.push(row); continue; }
      try { await api(user, '/employees', row.fields); added++; }
      catch (failure) { results.push({ ...row, fields: undefined, problem: (failure as Error).message }); }
    }
    setBusy(false);
    setRows(results.length ? results : null);
    setMessage(`${added} employee${added === 1 ? '' : 's'} added.${results.length ? ' The rows below were not added.' : ''}`);
    await onChanged();
  }
  const ready = rows?.filter(row => row.fields).length ?? 0;

  return <details className="panel employee-tools employee-record-disclosure">
    <summary><FileSpreadsheet size={17} aria-hidden="true"/><span>CSV tools</span><ChevronDown size={16} aria-hidden="true"/></summary>
    <div className="employee-record-disclosure-body">
    <div className="record-actions">
      <ReportButton user={user} report="employees" label="Export CSV"/>
      <label className="button file-button"><Upload size={17}/> Import CSV<input type="file" accept=".csv,text/csv" onChange={event => void choose(event)} disabled={busy}/></label>
      <button className="button" onClick={template}><Download size={16} aria-hidden="true"/> Download import template</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="success" role="status">{message}</p>}
    {rows && <div className="import-review">
      <p><strong>{ready} ready to add</strong>{rows.length - ready > 0 && <>, <strong>{rows.length - ready} with problems</strong> (these are skipped)</>}. Employees that already exist are never overwritten. Assign new employees to their projects from the Projects screen afterwards.</p>
      {rows.some(row => row.problem) && <div className="table-wrap"><table><thead><tr><th scope="col">Row</th><th scope="col">Employee ID</th><th scope="col">Problem</th></tr></thead>
        <tbody>{rows.filter(row => row.problem).slice(0, 50).map(row => <tr key={row.line}><td>{row.line}</td><td>{row.code}</td><td>{row.problem}</td></tr>)}</tbody></table></div>}
      <div className="actions"><button className="button primary" disabled={busy || !ready} onClick={() => void importAll()}>{busy ? 'Adding…' : `Add ${ready} employee${ready === 1 ? '' : 's'}`}</button>
        <button className="button" disabled={busy} onClick={() => setRows(null)}>Cancel</button></div>
    </div>}
    </div>
  </details>;
}

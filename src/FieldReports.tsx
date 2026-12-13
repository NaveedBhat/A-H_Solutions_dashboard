import { PortalSelect } from './PortalSelect';
import { useEffect, useState, type FormEvent } from 'react';
import { Check, Download, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { businessDate, type Staff } from '../shared/domain';
import { canCreateModule, isFieldLeader, reportActivities, reportRoles, type ModuleRecord } from '../shared/modules';
import { api } from './client';
import { downloadCsv, fetchAll } from './csv';
import type { ModuleOptions } from './ModuleForm';

type Report = ModuleRecord<'reports'>;
type TeamRole = typeof reportRoles[number];
const dateLabel = (date: string) => new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeZone: 'UTC',
}).format(new Date(date + 'T00:00:00Z'));
const total = (rows: Report[]) => rows.reduce((sum, row) => sum + row.input.completed, 0);

function summarize(rows: Report[], byRole: boolean) {
  const groups = new Map<string, Report[]>();
  for (const row of rows) {
    const key = (row.input.employeeId ?? row.input.projectId) + '/' + (byRole ? row.input.teamRole ?? '' : '');
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return Array.from(groups.values(), group => ({
    record: group[0], days: new Set(group.map(row => row.input.date)).size,
    entries: group.length, count: total(group),
  })).sort((a, b) => b.count - a.count || a.record.title.localeCompare(b.record.title));
}

const memberName = (row: Report) => row.input.employeeId ? row.title : row.projectTitle ?? row.title;

export function FieldReports({ user, staff, queue }: { user: User; staff: Staff; queue: string }) {
  const [revisit, setRevisit] = useState(false);
  const [search, setSearch] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterRole, setFilterRole] = useState<TeamRole | ''>('');
  const [teamRole, setTeamRole] = useState<TeamRole>('FSC');
  const [weekEnd, setWeekEnd] = useState(businessDate);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rows, setRows] = useState<Report[]>([]);
  const [options, setOptions] = useState<ModuleOptions>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canCreate = canCreateModule('reports', staff.role) && !isFieldLeader(staff);

  useEffect(() => {
    let current = true;
    void Promise.all([
      fetchAll<Report>(user, '/modules/reports' + (queue ? '?' + new URLSearchParams({ states: queue }) : '')),
      canCreate ? api<ModuleOptions>(user, '/modules/reports/options') : undefined,
    ]).then(([records, choices]) => {
      if (!current) return;
      setRows(records);
      setOptions(choices);
    }).catch((failure: Error) => { if (current) setError(failure.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [user, queue, canCreate]);

  const today = businessDate();
  const activity = reportActivities[revisit ? 1 : 0];
  const dayRows = rows.filter(row => row.input.activity === activity);
  const query = search.trim().toLowerCase();
  const matching = dayRows.filter(row => [memberName(row), row.reportEmployeeCode, row.input.teamRole, row.projectTitle, row.input.notes]
    .join(' ').toLowerCase().includes(query));
  const filtered = matching.filter(row => (!filterDate || row.input.date === filterDate) &&
    (!revisit || !filterRole || row.input.teamRole === filterRole))
    .sort((a, b) => b.input.date.localeCompare(a.input.date) || b.createdAt.localeCompare(a.createdAt));
  const start = new Date(weekEnd + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - 6);
  const weekStart = start.toISOString().slice(0, 10);
  const weekly = matching.filter(row => row.input.date >= weekStart && row.input.date <= weekEnd);
  const summary = summarize(revisit ? filtered : weekly, revisit);
  const weekLabel = dateLabel(weekStart) + ' – ' + dateLabel(weekEnd);
  const person = revisit ? 'Team Member' : 'Employee';
  const amount = revisit ? 'Visits Logged' : 'Activations Done';
  const reportTitle = revisit ? 'Google Pay Revisit' : 'Jio Fiber / AirFiber';
  const metrics = revisit ? [
    ['Total Visits Logged', total(filtered), `Across ${filtered.length} date-wise logs`],
    ['FSC Visits (Field Sales)', total(filtered.filter(row => row.input.teamRole === 'FSC')), 'Field Sales Coordinators'],
    ['TL Visits (Team Leaders)', total(filtered.filter(row => row.input.teamRole === 'TL')), 'Team Leader revisits'],
    ['ASM Visits (Area Managers)', total(filtered.filter(row => row.input.teamRole === 'ASM')), 'Area Sales Manager checks'],
  ] : [
    ["Today's Activations", total(matching.filter(row => row.input.date === today)), dateLabel(today)],
    ['7-Day Weekly Total', total(weekly), weekLabel],
    ['Total Logged Activations', total(matching), `Across ${matching.length} daily logs`],
    ['Active Employees (Week)', summary.filter(item => item.record.input.employeeId && item.count > 0).length, 'Contributing activations this week'],
  ];

  function changeReport(next: boolean) {
    setEditingId(null);
    setRevisit(next);
    setSearch('');
    setFilterDate('');
    setFilterRole('');
    setTeamRole('FSC');
    setNotice('');
    setError('');
  }

  async function mutate(operation: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    setError('');
    try { await operation(); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const employee = options?.employees.find(choice => choice.id === data.get('employee'));
    if (!employee?.projectId) return;
    void mutate(async () => {
      const record = await api<Report>(user, '/modules/reports', {
        projectId: employee.projectId, employeeId: employee.id, date: data.get('date'), activity,
        ...(revisit ? { teamRole } : {}), completed: Number(data.get('completed')), notes: data.get('notes'),
      });
      setRows(previous => [record, ...previous]);
      form.reset();
      setNotice(revisit ? 'Visit log saved.' : 'Activation entry saved.');
    });
  }

  function remove(row: Report) {
    if (!window.confirm(`Remove the log for ${memberName(row)} on ${dateLabel(row.input.date)}?`)) return;
    void mutate(async () => {
      await api(user, `/modules/reports/${row.id}/action`, { action: 'remove-report', fields: { updatedAt: row.updatedAt } });
      setRows(previous => previous.filter(item => item.id !== row.id));
      if (editingId === row.id) setEditingId(null);
      setNotice('Log removed.');
    });
  }

  function editCount(event: FormEvent<HTMLFormElement>, row: Report) {
    event.preventDefault();
    const completed = Number(new FormData(event.currentTarget).get('completed'));
    void mutate(async () => {
      const updated = await api<Report>(user, `/modules/reports/${row.id}/action`, {
        action: 'edit-report-count', fields: { completed, updatedAt: row.updatedAt },
      });
      setRows(previous => previous.map(item => item.id === updated.id ? updated : item));
      setEditingId(null);
      setNotice(revisit ? 'Visit count updated.' : 'Activation count updated.');
    });
  }

  function approve(row: Report) {
    void mutate(async () => {
      const updated = await api<Report>(user, `/modules/reports/${row.id}/action`, { action: 'accept' });
      setRows(previous => previous.flatMap(item => item.id !== row.id ? [item] : queue ? [] : [updated]));
      setNotice('Log approved.');
    });
  }

  function exportDaily() {
    downloadCsv(revisit ? 'google-pay-revisit.csv' : 'jio-fiber-activations.csv', [
      ['Date', person, 'Employee ID', ...(revisit ? ['Role'] : []), amount, 'Notes'],
      ...filtered.map(row => [row.input.date, memberName(row), row.reportEmployeeCode ?? '',
        ...(revisit ? [row.input.teamRole ?? ''] : []), String(row.input.completed), row.input.notes]),
    ]);
  }

  function exportWeekly() {
    downloadCsv(`jio-fiber-week-ending-${weekEnd}.csv`, [
      ['Employee', 'Employee ID', 'Days Logged', 'Entries', 'Weekly Activations'],
      ...summary.map(item => [memberName(item.record), item.record.reportEmployeeCode ?? '',
        String(item.days), String(item.entries), String(item.count)]),
      ['Weekly Team Total', '', '', '', String(total(weekly))],
    ]);
  }

  return <div className="field-reports">
    <header className="reports-heading">
      <div><h1>Jio Fiber / AirFiber &amp; Google Pay Revisit Reports</h1>
        <p>Track daily Jio Fiber / AirFiber activations and Google Pay Revisit visits by FSC, TL and ASM.</p></div>
      <div className="reports-controls">
        <div className="reports-segment" role="group" aria-label="Report type">
          <button className="button" aria-pressed={!revisit} disabled={busy} onClick={() => changeReport(false)}>Jio Fiber / AirFiber</button>
          <button className="button" aria-pressed={revisit} disabled={busy} onClick={() => changeReport(true)}>Google Pay Revisit</button>
        </div>
        <button className="button" onClick={exportDaily} disabled={loading || !filtered.length}><Download size={16}/> Export CSV</button>
      </div>
    </header>
    {queue && <p>Showing logs awaiting approval. <a href="#reports">View all logs</a></p>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <section className="panel reports-filters" aria-label="Report filters">
      <label className="search"><Search size={17}/><input aria-label="Search reports"
        placeholder={revisit ? 'Search team member, FSC/TL/ASM, or notes…' : 'Search employee name, ID, or notes…'}
        value={search} onChange={event => setSearch(event.target.value)}/></label>
      {revisit && <div className="reports-segment" role="group" aria-label="Filter by role">
        {(['', ...reportRoles] as const).map(role => <button key={role} className="button" aria-pressed={filterRole === role} onClick={() => setFilterRole(role)}>{role || 'All Roles'}</button>)}
      </div>}
      <label>Filter Date<input type="date" value={filterDate} onChange={event => setFilterDate(event.target.value)}/></label>
    </section>
    <div className="reports-metrics" aria-busy={loading}>
      {metrics.map(([label, value, detail]) => <section className="panel reports-metric" key={label}>
        <h2>{label}</h2><strong>{loading ? '—' : value}</strong><small>{detail}</small>
      </section>)}
    </div>
    {canCreate && !queue && <form key={activity} className="panel record-form experience-form" onSubmit={save}>
      <h2>Log Daily {reportTitle} {revisit ? 'Visits' : 'Activations'}</h2>
      <div className="portal-select-field"><span>{person} *</span><PortalSelect label={person} name="employee" defaultValue="" required>
        <option value="" disabled>{loading ? 'Loading employees…' : 'Select ' + person.toLowerCase()}</option>
        {options?.employees.map(employee => <option key={employee.id} value={employee.id}>{employee.label}</option>)}
      </PortalSelect></div>
      {revisit && <fieldset className="reports-role"><legend>Team Role (FSC / TL / ASM) *</legend>
        <div className="reports-segment">{reportRoles.map(role => <button type="button" key={role} className="button"
          aria-pressed={teamRole === role} onClick={() => setTeamRole(role)}>{role}</button>)}</div>
      </fieldset>}
      <div className="experience-dates">
        <label>Date *<input type="date" name="date" required defaultValue={today}/></label>
        <label>{amount} *<input type="number" name="completed" min="0" max="1000000" required defaultValue={1}/></label>
      </div>
      <label>Optional Notes<input name="notes" maxLength={900}
        placeholder={revisit ? 'Market cluster or soundbox audit summary' : 'Fiber / AirFiber split or zone notes'}/></label>
      <button className="button primary experience-save" disabled={busy || !options?.employees.length}>
        <Plus size={17}/> {revisit ? 'Save Visit Log' : 'Save Activation Entry'}
      </button>
    </form>}
    <section className="panel reports-register">
      <header className="panel-title"><div>
        <h2>{revisit ? 'Team Member Revisit Summary (FSC / TL / ASM)' : 'Weekly Employee Report (' + weekLabel + ')'}</h2>
        <p>{revisit ? 'Cumulative visit totals per team member based on current filters.' : 'Employee-wise 7-day Jio Fiber / AirFiber activation totals.'}</p>
      </div>{!revisit && <div className="reports-controls">
        <label>Week Ending<input type="date" value={weekEnd} onChange={event => setWeekEnd(event.target.value || today)}/></label>
        <button className="button" disabled={!summary.length} onClick={exportWeekly}><Download size={16}/> Weekly CSV</button>
      </div>}</header>
      {summary.length ? <div className="table-wrap stack"><table>
        <thead><tr>{[person, ...(revisit ? ['Role', 'Days Active', 'Total Visits'] : ['Days Logged', 'Entries', 'Weekly Activations'])]
          .map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{summary.map(({ record, days, entries, count }) => <tr key={record.id}>
          <td data-label={person}><strong>{memberName(record)}</strong><small>{record.reportEmployeeCode}</small></td>
          {revisit && <td data-label="Role">{record.input.teamRole ?? '—'}</td>}
          <td data-label={revisit ? 'Days Active' : 'Days Logged'}>{days}</td>
          {!revisit && <td data-label="Entries">{entries}</td>}
          <td data-label={revisit ? 'Total Visits' : 'Weekly Activations'}><strong>{count}</strong></td>
        </tr>)}</tbody>
        {!revisit && <tfoot><tr><th scope="row" colSpan={3}>Weekly Team Total</th><td>{total(weekly)}</td></tr></tfoot>}
      </table></div> : <p className="empty">{loading ? 'Loading reports…' : revisit ? 'No Google Pay Revisit visits matching the active filters.' : 'No activations in this week.'}</p>}
    </section>
    <section className="panel reports-register">
      <header className="panel-title"><h2>Date-Wise {reportTitle} Log ({filtered.length})</h2></header>
      {filtered.length ? <div className="table-wrap stack"><table>
        <thead><tr>{['Date', person, ...(revisit ? ['Role'] : []), amount, 'Notes', ...(staff.role === 'admin' ? ['Actions'] : [])]
          .map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{filtered.map(row => <tr key={row.id}>
          <td data-label="Date">{dateLabel(row.input.date)}</td>
          <td data-label={person}><strong>{memberName(row)}</strong><small>{row.reportEmployeeCode}</small></td>
          {revisit && <td data-label="Role">{row.input.teamRole ?? '—'}</td>}
          <td data-label={amount}>{editingId === row.id
            ? <form className="report-count-editor" onSubmit={event => editCount(event, row)}>
              <input autoFocus type="number" name="completed" aria-label={amount}
                required min="0" max="1000000" defaultValue={row.input.completed} disabled={busy}/>
              <button className="icon-button" aria-label="Save count" title="Save count" disabled={busy}><Check size={16}/></button>
              <button type="button" className="icon-button" aria-label="Cancel edit" title="Cancel edit"
                onClick={() => setEditingId(null)} disabled={busy}><X size={16}/></button>
            </form>
            : <strong>{row.input.completed}</strong>}</td>
          <td data-label="Notes">{row.input.notes || '—'}</td>
          {staff.role === 'admin' && <td data-label="Actions"><div className="reports-row-actions">
            {row.state === 'submitted' && queue && <button className="button" onClick={() => approve(row)} disabled={busy}>Approve</button>}
            <button className="icon-button" aria-label={'Edit log for ' + memberName(row)} title="Edit count"
              onClick={() => setEditingId(row.id)} disabled={busy || editingId === row.id}><Pencil size={15}/></button>
            <button className="icon-button" aria-label={'Remove log for ' + memberName(row)} title="Remove log" onClick={() => remove(row)} disabled={busy}><Trash2 size={16}/></button>
          </div></td>}
        </tr>)}</tbody>
      </table></div> : <p className="empty">{loading ? 'Loading logs…' : dayRows.length ? 'No entries matching the active filters.' : `No ${reportTitle} entries logged yet.`}</p>}
    </section>
  </div>;
}

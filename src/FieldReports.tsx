import { PortalSelect } from './PortalSelect';
import { useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, ChartNoAxesCombined, Check, ClipboardList, Download, MapPin, Network, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { businessDate, type Staff } from '../shared/domain';
import { canCreateModule, isFieldLeader, reportActivities, reportRoles, showGooglePayRevisitReports, type ModuleRecord } from '../shared/modules';
import { api } from './client';
import { downloadCsv, fetchAll } from './csv';
import type { ModuleOptions } from './ModuleForm';

type Report = ModuleRecord<'reports'>;
type TeamRole = typeof reportRoles[number];
const logPageSize = 15;
const entriesHeading = 'Entries Recorded';
const countFormat = new Intl.NumberFormat('en-IN');
const metricIcons = [CalendarDays, ChartNoAxesCombined, ClipboardList, Users] as const;
const csvPeriods = ['Daily', 'Weekly', 'Monthly'] as const;
type ReportPeriod = (typeof csvPeriods)[number] | 'Current filters';
const monthLabel = (month: string) => new Intl.DateTimeFormat('en-GB', {
  month: 'long', year: 'numeric', timeZone: 'UTC',
}).format(new Date(month + '-01T00:00:00Z'));
const dateLabel = (date: string) => new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeZone: 'UTC',
}).format(new Date(date + 'T00:00:00Z'));
const total = (rows: Report[]) => rows.reduce((sum, row) => sum + row.input.completed, 0);
const daysLogged = (rows: Report[]) => new Set(rows.map(row => row.input.date)).size;
const employeeCode = (row: Report) => row.reportEmployeeCode || row.input.employeeId || '';

function summarize(rows: Report[], byRole: boolean) {
  const groups = new Map<string, Report[]>();
  for (const row of rows) {
    const owner = row.input.employeeId ? 'employee/' + row.input.employeeId : 'project/' + row.input.projectId;
    const key = owner + '/' + (byRole ? row.input.teamRole ?? '' : '');
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return Array.from(groups.values(), group => ({
    record: group[0], days: daysLogged(group),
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
  const [period, setPeriod] = useState<ReportPeriod>('Daily');
  const [reportDate, setReportDate] = useState(businessDate);
  const [weekEnd, setWeekEnd] = useState(businessDate);
  const [reportMonth, setReportMonth] = useState(() => businessDate().slice(0, 7));
  const [visibleLogCount, setVisibleLogCount] = useState(logPageSize);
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
  const matching = dayRows.filter(row => [memberName(row), employeeCode(row), row.input.teamRole, row.projectTitle, row.input.notes]
    .join(' ').toLowerCase().includes(query));
  const roleMatches = matching.filter(row => !revisit || !filterRole || row.input.teamRole === filterRole);
  const filtered = roleMatches.filter(row => !filterDate || row.input.date === filterDate)
    .sort((a, b) => b.input.date.localeCompare(a.input.date) || b.createdAt.localeCompare(a.createdAt));
  const start = new Date(weekEnd + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - 6);
  const weekStart = start.toISOString().slice(0, 10);
  const weekly = roleMatches.filter(row => row.input.date >= weekStart && row.input.date <= weekEnd);
  const weekLabel = dateLabel(weekStart) + ' – ' + dateLabel(weekEnd);
  const monthStart = reportMonth + '-01';
  const lastDay = new Date(monthStart + 'T00:00:00Z');
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  const monthEnd = lastDay.toISOString().slice(0, 10);
  const periods = {
    Daily: {
      rows: () => roleMatches.filter(row => row.input.date === reportDate), label: dateLabel(reportDate),
      from: reportDate, to: reportDate,
      inputLabel: 'Report date', value: reportDate, change: setReportDate, fileSuffix: reportDate,
    },
    Weekly: {
      rows: () => weekly, label: weekLabel, from: weekStart, to: weekEnd,
      inputLabel: 'Week Ending', value: weekEnd, change: setWeekEnd, fileSuffix: 'week-ending-' + weekEnd,
    },
    Monthly: {
      rows: () => roleMatches.filter(row => row.input.date >= monthStart && row.input.date <= monthEnd),
      label: monthLabel(reportMonth), from: monthStart, to: monthEnd,
      inputLabel: 'Report month', value: reportMonth, change: setReportMonth, fileSuffix: reportMonth,
    },
  };
  const selection = period === 'Current filters' ? null : periods[period];
  const periodRows = selection ? selection.rows() : filtered;
  const summary = summarize(periodRows, revisit);
  const periodTotal = total(periodRows);
  const periodDays = daysLogged(periodRows);
  const person = revisit ? 'Team Member' : 'Employee';
  const amount = revisit ? 'Visits Logged' : 'Activations Done';
  const reportTitle = revisit ? 'Google Pay Revisit' : 'Jio Fiber / AirFiber';
  const periodOptions: readonly ReportPeriod[] = revisit ? ['Current filters', ...csvPeriods] : csvPeriods;
  const countHeading = selection ? period + (revisit ? ' Visits' : ' Activations') : 'Total Visits';
  const metrics = revisit ? [
    ['Total Visits Logged', total(filtered), `Across ${filtered.length} date-wise logs`],
    ['FSC Visits (Field Sales)', total(filtered.filter(row => row.input.teamRole === 'FSC')), 'Field Sales Coordinators'],
    ['TL Visits (Team Leaders)', total(filtered.filter(row => row.input.teamRole === 'TL')), 'Team Leader revisits'],
    ['ASM Visits (Area Managers)', total(filtered.filter(row => row.input.teamRole === 'ASM')), 'Area Sales Manager checks'],
  ] : [
    ["Today's Activations", total(matching.filter(row => row.input.date === today)), dateLabel(today)],
    ['7-Day Weekly Total', total(weekly), weekLabel],
    ['Total Logged Activations', total(matching), `Across ${matching.length} daily logs`],
    ['Active Employees (Week)', new Set(weekly.filter(row => row.input.employeeId && row.input.completed > 0).map(row => row.input.employeeId)).size, 'Contributing activations this week'],
  ];

  function changeReport(next: boolean) {
    if (next === revisit) return;
    setEditingId(null);
    setVisibleLogCount(logPageSize);
    setRevisit(next);
    setPeriod('Daily');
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
      ...filtered.map(row => [row.input.date, memberName(row), employeeCode(row),
        ...(revisit ? [row.input.teamRole ?? ''] : []), String(row.input.completed), row.input.notes]),
    ]);
  }

  function exportPeriod() {
    if (!selection) return;
    const filePrefix = revisit ? 'google-pay-revisit-' : 'jio-fiber-';
    const subject = revisit ? reportTitle : reportTitle + ' Activation';
    const context = [`A&H Solutions | ${period} ${subject} Report`, selection.from, selection.to];
    downloadCsv(filePrefix + selection.fileSuffix + '.csv', [
      ['Report Title', 'Period Start', 'Period End', 'Row Type', 'Employee ID', person + ' / Project Name',
        ...(revisit ? ['Team Role'] : []), 'Days Logged', entriesHeading, countHeading],
      ...summary.map(({ record, days, entries, count }) => [
        ...context, record.input.employeeId ? 'Employee' : 'Project', employeeCode(record), memberName(record),
        ...(revisit ? [record.input.teamRole ?? ''] : []), days, entries, count,
      ]),
      [...context, 'Team Total', '', period + ' Team Total', ...(revisit ? [''] : []), periodDays, periodRows.length, periodTotal],
    ]);
  }

  return <div className="field-reports">
    <header className="module-intro employee-intro reports-heading">
      <div><h1 className="reports-page-title"><ClipboardList size={20} aria-hidden="true"/> Jio Fiber Reports</h1>
        <p>{revisit ? 'Track Google Pay merchant revisits by team role.' : 'Track Jio Fiber and AirFiber activations.'}</p>
      </div>
      {showGooglePayRevisitReports && <div className="reports-controls">
        <div className="reports-segment" role="group" aria-label="Report type">
          <button className="button" aria-pressed={!revisit} disabled={busy} onClick={() => changeReport(false)}><Network size={15} aria-hidden="true"/> Jio Fiber / AirFiber</button>
          <button className="button" aria-pressed={revisit} disabled={busy} onClick={() => changeReport(true)}><MapPin size={15} aria-hidden="true"/> Google Pay Revisit</button>
        </div>
      </div>}
    </header>
    {queue && <p>Showing logs awaiting approval. <a href="#reports">View all logs</a></p>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <section className="panel reports-filters" aria-label="Report filters">
      <label className="search"><Search size={17}/><input aria-label="Search reports"
        placeholder={revisit ? 'Search name, role, or notes' : 'Search name, ID, or notes'}
        value={search} onChange={event => { setSearch(event.target.value); setVisibleLogCount(logPageSize); }}/></label>
      {revisit && <div className="reports-segment" role="group" aria-label="Filter by role">
        {(['', ...reportRoles] as const).map(role => <button key={role} className="button" aria-pressed={filterRole === role} onClick={() => { setFilterRole(role); setVisibleLogCount(logPageSize); }}>{role || 'All Roles'}</button>)}
      </div>}
      <label>Log date<input type="date" value={filterDate} onChange={event => { setFilterDate(event.target.value); setVisibleLogCount(logPageSize); }}/></label>
    </section>
    <div className="reports-metrics" aria-busy={loading}>
      {metrics.map(([label, value, detail], index) => {
        const Icon = metricIcons[index];
        return <section className="panel reports-metric" key={label}>
          <div><h2>{label}</h2><span className="reports-metric-icon"><Icon size={15} aria-hidden="true"/></span></div>
          <strong>{loading ? '—' : countFormat.format(Number(value))}</strong><small>{detail}</small>
        </section>;
      })}
    </div>
    {canCreate && !queue && <form key={activity} className="panel record-form reports-entry" onSubmit={save}>
      <h2>{revisit ? 'Log a revisit' : 'Log an activation'}</h2>
      <div className="reports-entry-fields">
        <div className="portal-select-field reports-entry-person"><span>{person} *</span><PortalSelect label={person} name="employee" defaultValue="" required>
          <option value="" disabled>{loading ? 'Loading employees…' : 'Select ' + person.toLowerCase()}</option>
          {options?.employees.map(employee => <option key={employee.id} value={employee.id}>{employee.label}</option>)}
        </PortalSelect></div>
        {revisit && <fieldset className="reports-role"><legend>Team Role (FSC / TL / ASM) *</legend>
          <div className="reports-segment">{reportRoles.map(role => <button type="button" key={role} className="button"
            aria-pressed={teamRole === role} onClick={() => setTeamRole(role)}>{role}</button>)}</div>
        </fieldset>}
        <label>Date *<input type="date" name="date" required defaultValue={today}/></label>
        <label>{amount} *<input type="number" name="completed" min="0" max="1000000" required defaultValue={1}/></label>
        <label className="reports-entry-notes">Optional notes<input name="notes" maxLength={900}
          placeholder={revisit ? 'e.g. Market area or audit notes' : 'e.g. Fiber split or zone notes'}/></label>
      </div>
      <button className="button primary reports-save" disabled={busy || !options?.employees.length}>
        <Plus size={17}/> {revisit ? 'Save Visit Log' : 'Save Activation Entry'}
      </button>
    </form>}
    <section className="panel reports-register" aria-labelledby="period-report-title">
      <header className="panel-title"><div>
        <h2 id="period-report-title">{selection
          ? `${period} ${person} Report`
          : 'Team Member Revisit Summary (FSC / TL / ASM)'}</h2>
        <p>{selection ? selection.label : 'Cumulative visit totals per team member based on current filters.'}</p>
      </div></header>
      <div className="reports-period-bar">
        <div className="reports-segment" role="group" aria-label="Report period">
          {periodOptions.map(option => <button key={option} type="button" className="button"
            aria-pressed={period === option} onClick={() => setPeriod(option)}>{option}</button>)}
        </div>
        {selection && <div className="reports-controls">
          <label>{selection.inputLabel}<input type={period === 'Monthly' ? 'month' : 'date'} value={selection.value}
            onChange={event => selection.change(event.target.value || (period === 'Monthly' ? today.slice(0, 7) : today))}/></label>
          <button type="button" className="button" disabled={loading || !summary.length} onClick={exportPeriod}><Download size={16} aria-hidden="true"/> {period} CSV</button>
        </div>}
      </div>
      {summary.length ? <div className="table-wrap stack"><table>
        <thead><tr>
          <th scope="col">{person}</th>
          {revisit && <th scope="col">Role</th>}
          <th scope="col" className="report-number">{selection ? 'Days Logged' : 'Days Active'}</th>
          {selection && <th scope="col" className="report-number">{entriesHeading}</th>}
          <th scope="col" className="report-number">{countHeading}</th>
        </tr></thead>
        <tbody>{summary.map(({ record, days, entries, count }) => <tr key={record.id}>
          <td data-label={person}><strong>{memberName(record)}</strong><small>{employeeCode(record)}</small></td>
          {revisit && <td data-label="Role">{record.input.teamRole ?? '—'}</td>}
          <td className="report-number" data-label={selection ? 'Days Logged' : 'Days Active'}>{days}</td>
          {selection && <td className="report-number" data-label={entriesHeading}>{entries}</td>}
          <td className="report-number" data-label={countHeading}><strong>{count}</strong></td>
        </tr>)}</tbody>
        {selection && <tfoot><tr><th scope="row" colSpan={revisit ? 2 : 1}>{period} Team Total</th>
          <td className="report-number" data-label="Days Logged">{periodDays}</td><td className="report-number" data-label={entriesHeading}>{periodRows.length}</td>
          <td className="report-number" data-label={revisit ? 'Visits' : 'Activations'}>{periodTotal}</td>
        </tr></tfoot>}
      </table></div> : <p className="empty">{loading ? 'Loading reports…' : selection
        ? 'No entries for this period and the active search or role filters.'
        : 'No Google Pay Revisit visits matching the active filters.'}</p>}
    </section>
    <section className="panel reports-register reports-log" aria-labelledby="reports-log-title" aria-busy={loading}>
      <header className="panel-title">
        <h2 id="reports-log-title">{revisit ? 'Revisit log' : 'Activation log'}</h2>
        <div className="reports-controls">
          {!loading && <small className="reports-log-count">{countFormat.format(filtered.length)} {filtered.length === 1 ? 'entry' : 'entries'}</small>}
          <button type="button" className="button" onClick={exportDaily} disabled={loading || !filtered.length}>
            <Download size={16} aria-hidden="true"/> Export CSV
          </button>
        </div>
      </header>
      {filtered.length ? <div className="table-wrap stack"><table>
        <thead><tr>{['Date', person, ...(revisit ? ['Role'] : []), amount, 'Notes', ...(staff.role === 'admin' ? ['Actions'] : [])]
          .map(label => <th scope="col" key={label} className={label === amount ? 'report-number' : undefined}>{label}</th>)}</tr></thead>
        <tbody>{filtered.slice(0, visibleLogCount).map(row => <tr key={row.id}>
          <td data-label="Date">{dateLabel(row.input.date)}</td>
          <td data-label={person}><span><strong>{memberName(row)}</strong><small>{employeeCode(row)}</small></span></td>
          {revisit && <td data-label="Role">{row.input.teamRole ?? '—'}</td>}
          <td className="report-number" data-label={amount}>{editingId === row.id
            ? <form className="report-count-editor" onSubmit={event => editCount(event, row)}>
              <input autoFocus type="number" name="completed" aria-label={amount}
                required min="0" max="1000000" defaultValue={row.input.completed} disabled={busy}/>
              <button className="icon-button" aria-label="Save count" title="Save count" disabled={busy}><Check size={16}/></button>
              <button type="button" className="icon-button" aria-label="Cancel edit" title="Cancel edit"
                onClick={() => setEditingId(null)} disabled={busy}><X size={16}/></button>
            </form>
            : <strong>{row.input.completed}</strong>}</td>
          <td data-label="Notes"><span>{row.input.notes || '—'}</span></td>
          {staff.role === 'admin' && <td data-label="Actions"><div className="reports-row-actions">
            {row.state === 'submitted' && queue && <button className="button" onClick={() => approve(row)} disabled={busy}>Approve</button>}
            <button className="icon-button" aria-label={'Edit log for ' + memberName(row)} title="Edit count"
              onClick={() => setEditingId(row.id)} disabled={busy || editingId === row.id}><Pencil size={15}/></button>
            <button className="icon-button reports-remove" aria-label={'Remove log for ' + memberName(row)} title="Remove log" onClick={() => remove(row)} disabled={busy}><Trash2 size={16}/></button>
          </div></td>}
        </tr>)}</tbody>
      </table></div> : <p className="empty">{loading ? 'Loading logs…' : dayRows.length ? 'No entries matching the active filters.' : `No ${reportTitle} entries logged yet.`}</p>}
      {filtered.length > visibleLogCount && <div className="reports-log-more">
        <small>Showing {countFormat.format(visibleLogCount)} of {countFormat.format(filtered.length)} entries</small>
        <button type="button" className="button" onClick={() => setVisibleLogCount(count => count + logPageSize)}>Show more entries</button>
      </div>}
    </section>
  </div>;
}

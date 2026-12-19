import { useDeferredValue, useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, FileText, Pencil, Search, Trash2, UserPlus, Users, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { deployedEmployeeColumns, deployedEmployeeFields, deployedEmployeesPath, deploymentCompensationModels, type DeployedEmployee } from '../shared/deployedEmployees';
import { businessDate, formatMoney } from '../shared/domain';
import { api, type PageResult } from './client';
import { fetchAll, saveFile } from './csv';
import { useDelete } from './DeleteRecord';
import { PortalSelect } from './PortalSelect';
import { EmployeePicker } from './EmployeePicker';
import { Empty, shortDate, SkeletonTable, useLoad } from './ui';

function EmployeeEditor({ record, user, onCancel, onSaved }: {
  record?: DeployedEmployee; user: User; onCancel: () => void; onSaved: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [employeeId, setEmployeeId] = useState(record?.employeeId);
  const [person, setPerson] = useState({
    name: record?.name ?? '', phone: record?.phone ?? '', joiningDate: record?.joiningDate ?? '',
    department: record?.department ?? '', location: record?.location ?? '',
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = deployedEmployeeFields.safeParse({
      ...Object.fromEntries(form),
      salary: Math.round(Number(form.get('salary')) * 100),
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setError(issue.path[0] === 'salary' ? 'Enter a positive salary amount in INR.' : issue.path[0] === 'phone' ? 'Enter a valid phone number.' : 'Check the required employee details.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const fields = { ...parsed.data, employeeId: employeeId ?? null };
      await api<DeployedEmployee>(user, deployedEmployeesPath + (record ? '/' + record.id : ''),
        record ? { revision: record.revision, fields } : fields);
      onSaved();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return <form className="record-form employee-form deployed-employee-form" onSubmit={submit}>
    <header className="employee-form-header">
      <div><h2 ref={heading} tabIndex={-1}>{record ? 'Edit deployed employee' : 'New deployed employee'}</h2>
        </div>
      <button className="icon-button" type="button" aria-label="Close employee form" disabled={saving} onClick={onCancel}><X size={18}/></button>
    </header>
    {employeeId ? <div className="deployed-employee-link">
      <span>Linked to Employees</span>
      <button type="button" className="button small" disabled={saving} onClick={() => setEmployeeId(undefined)}>Unlink employee</button>
    </div> : <div>
      <span>Existing employee (optional)</span>
      <EmployeePicker user={user} label="Existing employee" required={false} activeOnly={false} onSelect={employee => {
        setEmployeeId(employee.id);
        setPerson({
          name: employee.name, phone: employee.phone || person.phone, joiningDate: employee.joiningDate,
          department: employee.department, location: employee.location,
        });
      }}/>
    </div>}
    <fieldset className="form-grid deployed-employee-fields deployed-employee-details" disabled={saving}>
      <label>Name<input name="name" value={person.name} onChange={event => setPerson({ ...person, name: event.target.value })} placeholder="e.g. Amina Dar" maxLength={120} required/></label>
      <label>Phone number<input name="phone" type="tel" value={person.phone} onChange={event => setPerson({ ...person, phone: event.target.value })} placeholder="e.g. 0194 234 5678" maxLength={32} required/></label>
      <label>Date of joining<input name="joiningDate" type="date" value={person.joiningDate} onChange={event => setPerson({ ...person, joiningDate: event.target.value })} required/></label>
      <label>Department<input name="department" value={person.department} onChange={event => setPerson({ ...person, department: event.target.value })} placeholder="e.g. Operations" maxLength={120} required/></label>
      <label>Location<input name="location" value={person.location} onChange={event => setPerson({ ...person, location: event.target.value })} maxLength={120} placeholder="e.g. Srinagar" required/></label>
    </fieldset>
    <fieldset className="form-grid deployed-employee-fields deployed-employee-pay" disabled={saving}>
      <div className="portal-select-field"><span>Compensation Model</span>
        <PortalSelect label="Compensation Model" name="compensationModel" defaultValue={record?.compensationModel ?? ''} disabled={saving} required>
          <option value="" disabled>Select who pays the salary</option>
          {deploymentCompensationModels.map(model => <option key={model}>{model}</option>)}
        </PortalSelect>
      </div>
      <label>Salary (INR)<input name="salary" type="number" min="0.01" max="1000000000" step="0.01" placeholder="e.g. 25000" defaultValue={record && record.salary / 100} required/></label>
    </fieldset>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="actions">
      <button className="button" type="button" onClick={onCancel} disabled={saving}>Cancel</button>
      <button className="button primary" disabled={saving}>{saving ? 'Saving…' : 'Save employee'}</button>
    </div>
  </form>;
}

export default function DeployedEmployees({ user }: { user: User }) {
  const [editor, setEditor] = useState<DeployedEmployee | 'new'>();
  const [query, setQuery] = useState('');
  const phrase = useDeferredValue(query.trim());
  const [pages, setPages] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [exporting, setExporting] = useState<'xlsx' | 'pdf'>();
  const [exportError, setExportError] = useState('');
  const [notice, setNotice] = useState('');
  const params = new URLSearchParams({ q: phrase, r: String(refresh) });
  const cursor = pages.at(-1);
  if (cursor) params.set('cursor', cursor);
  const { data, error } = useLoad<PageResult<DeployedEmployee>>(user, deployedEmployeesPath + '?' + params);

  const deletion = useDelete(user, () => {
    setPages([]);
    setRefresh(value => value + 1);
    setNotice('Deployment record deleted.');
  });

  async function exportEmployees(format: 'xlsx' | 'pdf') {
    setExporting(format);
    setExportError('');
    try {
      const date = businessDate();
      const records = fetchAll<DeployedEmployee>(user, deployedEmployeesPath);
      const file = format === 'pdf'
        ? await Promise.all([records, import('./deployedEmployeesPdf')])
          .then(([items, { deployedEmployeesPdf }]) => deployedEmployeesPdf(items, date))
        : await Promise.all([records, import('./deployedEmployeesExcel')])
          .then(([items, { deployedEmployeesWorkbook }]) => new Blob(
            [new Uint8Array(deployedEmployeesWorkbook(items, date))],
            { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
          ));
      saveFile('AH-Deployed-Employees-' + date + '.' + format, file);
    } catch (failure) {
      setExportError(failure instanceof Error ? failure.message : 'The report could not be generated. Try again.');
    } finally {
      setExporting(undefined);
    }
  }

  function openEditor(value: DeployedEmployee | 'new') {
    setNotice('');
    setEditor(value);
  }

  return <>
    <div className="module-intro employee-intro">
      <div><h1>Deployed Employees</h1><p>Manage government and semi-government employee deployments and payroll details.</p></div>
      <div className="header-actions deployed-export-actions">
        <button className="button" onClick={() => void exportEmployees('xlsx')} disabled={Boolean(exporting)}><Download size={16}/>{exporting === 'xlsx' ? 'Generating Excel…' : 'Generate Excel'}</button>
        <button className="button" onClick={() => void exportEmployees('pdf')} disabled={Boolean(exporting)}><FileText size={16}/>{exporting === 'pdf' ? 'Generating PDF…' : 'Generate PDF'}</button>
        <button className="button primary" disabled={Boolean(editor)} onClick={() => openEditor('new')}><UserPlus size={17}/> Add employee</button>
      </div>
    </div>
    {exportError && <p role="alert" className="error">{exportError}</p>}
    {editor && <EmployeeEditor key={editor === 'new' ? 'new' : editor.id} user={user} record={editor === 'new' ? undefined : editor}
      onCancel={() => setEditor(undefined)} onSaved={() => {
        setEditor(undefined);
        setPages([]);
        setRefresh(value => value + 1);
        setNotice('Employee record saved.');
      }}/>}
    {notice && <p role="status">{notice}</p>}
    <div className="panel employee-directory-filters">
      <label className="search"><Search size={17}/><input aria-label="Search records" placeholder="Search by name, phone, department, or location" value={query} maxLength={120}
        onChange={event => { setPages([]); setQuery(event.currentTarget.value); }}/></label>
    </div>
    <section className="panel employee-directory-panel" aria-label="Deployed employee directory">
      {error ? <p role="alert" className="error">{error} <button className="button small" onClick={() => setRefresh(value => value + 1)}>Retry</button></p>
        : !data ? <SkeletonTable columns={8}/>
        : data.items.length === 0 ? <Empty icon={Users} title={phrase ? 'No matching employees' : 'No deployed employees yet'}/>
        : <div className="table-wrap stack" role="region" aria-label="Deployed employee register" tabIndex={0}>
          <table className="employee-directory deployed-employees-grid">
            <thead><tr>{deployedEmployeeColumns.map(column => <th scope="col" key={column}>{column}</th>)}<th scope="col">Actions</th></tr></thead>
            <tbody>{data.items.map(record => {
              const values = [record.phone, shortDate(record.joiningDate), record.department, record.location, record.compensationModel, '₹' + formatMoney(record.salary)];
              return <tr key={record.id}>
                <td data-label="Employee"><strong>{record.name}</strong>{record.employeeId && <small>Linked to Employees</small>}</td>
                {values.map((value, index) => <td key={deployedEmployeeColumns[index + 1]} data-label={deployedEmployeeColumns[index + 1]}>
                  <small className="deployed-cell-label" aria-hidden="true">{deployedEmployeeColumns[index + 1]}</small>{value}
                </td>)}
                <td data-label="Actions"><div className="employee-row-actions deployed-card-actions">
                  <button className="icon-button" title="Edit employee" aria-label={'Edit ' + record.name} disabled={Boolean(editor)} onClick={() => openEditor(record)}>
                    <Pencil size={16}/><span>Edit</span>
                  </button>
                  <button className="icon-button delete-action" title="Delete deployment" aria-label={'Delete ' + record.name} disabled={Boolean(editor)}
                    onClick={() => deletion.ask({ type: 'deployed-employees', id: record.id, name: record.name, revision: record.revision })}>
                    <Trash2 size={16}/><span>Delete</span>
                  </button>
                </div></td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      {(pages.length > 0 || data?.next) && <div className="panel-title">
        <span>Page {pages.length + 1}</span>
        <div className="actions">
          <button className="button small" disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>Previous</button>
          <button className="button small" disabled={!data?.next} onClick={() => { if (data?.next) setPages([...pages, data.next]); }}>Next</button>
        </div>
      </div>}
    </section>
    {deletion.dialog}
  </>;
}

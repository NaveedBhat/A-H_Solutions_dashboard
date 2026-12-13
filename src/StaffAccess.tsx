import { PortalSelect } from './PortalSelect';
import { useDelete } from './DeleteRecord';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Mail, Pencil, Plus, ShieldCheck, ShieldOff, Trash2, UserRound } from 'lucide-react';
import { roles, type Role } from '../shared/domain';
import { roleNames, type StaffAccount, type StaffProject } from '../shared/staffAccess';
import { api, usesLocalAuth, type PageResult } from './client';
import { Empty, SkeletonTable, useLoad } from './ui';
import { ReportButton } from './ReportButton';

const route = '/staff-access';
type StaffChange = { role: Role; active: boolean; project?: Pick<StaffProject, 'id' | 'module'> };

function FieldProject({ user, onChange }: { user: User; onChange: (project?: StaffChange['project']) => void }) {
  const { data, error } = useLoad<StaffProject[]>(user, route + '/projects');
  if (error) return <p role="alert" className="error">{error}</p>;
  if (!data) return <p role="status" className="form-hint">Loading available projects…</p>;
  if (!data.length) return <p className="form-hint">No active projects are available to assign. This account will have no project access.</p>;
  return <div className="portal-select-field"><span>Project scope</span><PortalSelect label="Project scope" defaultValue="" onChange={value => {
      const project = data.find(item => `${item.module}/${item.id}` === value);
      onChange(project && { id: project.id, module: project.module });
    }}>
      <option value="">No project access</option>
      {data.map(item => <option key={`${item.module}/${item.id}`} value={`${item.module}/${item.id}`}>{item.title}</option>)}
    </PortalSelect></div>;
}

function AccessForm({ user, account, busy, onCancel, onSave }: {
  user: User; account?: StaffAccount; busy: boolean; onCancel: () => void;
  onSave: (fields: StaffChange & { email?: string; displayName?: string }) => void;
}) {
  const [role, setRole] = useState<Role>(account?.role ?? 'hr');
  const [project, setProject] = useState<StaffChange['project']>();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const access = { role, active: account ? data.get('active') === 'true' : true, project };
    onSave(account ? access : { ...access, email: String(data.get('email')), displayName: String(data.get('displayName')) });
  }

  return <form className="record-form" onSubmit={submit}>
    <h2>{account ? 'Edit access for ' + account.displayName : 'Add staff access'}</h2>
    <div className="form-grid">
      {!account && <>
        <label>Full name<input name="displayName" required maxLength={120} autoFocus/></label>
        <label>Work email<input name="email" type="email" required maxLength={250}/></label>
      </>}
      <div className="portal-select-field"><span>Role</span><PortalSelect label="Role" value={role} autoFocus={Boolean(account)} onChange={value => {
        setRole(value as Role);
        setProject(undefined);
      }}>{roles.filter(value => value !== 'payroll' || account?.role === 'payroll').map(value => <option value={value} key={value}>{roleNames[value]}</option>)}</PortalSelect></div>
      {account && <div className="portal-select-field"><span>Access</span><PortalSelect label="Access" name="active" defaultValue={String(account.active)}>
        <option value="true">Active</option><option value="false">Revoked</option>
      </PortalSelect></div>}
      {role === 'field' && (!account || !account.projectIds.length) && <FieldProject user={user} onChange={setProject}/>}
    </div>
    <p className="form-hint">{account
      ? 'Revoking access blocks the account from the portal. You can restore access later.'
      : 'Staff can use “Set or reset your password” on the sign-in page to choose a password.'}</p>
    <div className="actions">
      <button className="button primary" disabled={busy}>{busy ? 'Saving…' : account ? 'Save access' : 'Grant access'}</button>
      <button className="button" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

export default function StaffAccess({ user }: { user: User }) {
  const [page, setPage] = useState<PageResult<StaffAccount>>({ items: [], next: null });
  const [editing, setEditing] = useState<StaffAccount | 'new' | null>(null);
  const [pendingAccess, setPendingAccess] = useState<StaffAccount | null>(null);
  const accessDialog = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const deletion = useDelete(user, target => {
    setPage(previous => ({ ...previous, items: previous.items.filter(account => account.uid !== target.id) }));
    setNotice(`Deleted staff access for ${target.name}.`);
  });
  const [showTestAccounts, setShowTestAccounts] = useState(false);
  const demoEmailsByName = new Map(page.items
    .filter(account => /^(admin|hr|field)@example\.test$/i.test(account.email ?? ''))
    .map(account => [account.displayName, account.email]));
  const testAccounts = usesLocalAuth ? page.items.filter(account => account.uid !== user.uid && (
    /^(?:admin|access|field)-[a-f0-9-]{8,36}@example\.test$/i.test(account.email ?? '')
    || account.email === 'payroll@example.test'
    || (!account.email && (demoEmailsByName.has(account.displayName)
      || account.displayName === 'Sample field leader'
      || account.displayName === 'Payroll Staff' && account.role === 'payroll'))
  )) : [];
  const testAccountIds = new Set(testAccounts.map(account => account.uid));
  const accounts = showTestAccounts ? page.items : page.items.filter(account => !testAccountIds.has(account.uid));
  const load = useCallback(async (cursor?: string) => {
    setLoading(true);
    setError('');
    try {
      const result = await api<PageResult<StaffAccount>>(user, route + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
      setPage(previous => cursor ? {
        items: [...new Map([...previous.items, ...result.items].map(account => [account.uid, account])).values()],
        next: result.next,
      } : result);
    } catch (failure) { setError((failure as Error).message); }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  async function save(fields: StaffChange & { email?: string; displayName?: string }, target = editing) {
    if (!target || saving) return;
    setSaving(true);
    setNotice('');
    setError('');
    try {
      const account = target === 'new'
        ? await api<StaffAccount>(user, route, fields)
        : await api<StaffAccount>(user, `${route}/${target.uid}`, {
          ...fields, previous: { role: target.role, active: target.active },
        });
      setPage(previous => ({
        // Only the edited record changed. Apply the server response without fetching the list again.
        items: target === 'new' ? [account, ...previous.items] : previous.items.map(item =>
          item.uid === account.uid ? { ...account, email: account.email ?? item.email } : item),
        next: previous.next,
      }));
      setEditing(null);
      if (pendingAccess) {
        accessDialog.current?.close();
        setNotice(`${account.active ? 'Restored' : 'Revoked'} access for ${account.displayName}.`);
      } else {
        setNotice(target === 'new' ? `Granted access to ${account.displayName}.` : `Saved access for ${account.displayName}.`);
      }
    } catch (failure) { setError((failure as Error).message); }
    finally { setSaving(false); }
  }

  return <>
    {deletion.dialog}
    <dialog ref={accessDialog} className="staff-access-dialog" aria-labelledby="staff-access-dialog-title"
      aria-describedby="staff-access-dialog-description"
      onCancel={event => { if (saving) event.preventDefault(); }}
      onClose={() => setPendingAccess(null)}>
      <h2 id="staff-access-dialog-title">{pendingAccess?.active ? 'Revoke access?' : 'Restore access?'}</h2>
      <p id="staff-access-dialog-description">{pendingAccess?.active
        ? `${pendingAccess.displayName} will lose portal access immediately. You can restore access from this page at any time.`
        : `${pendingAccess?.displayName ?? 'This staff member'} will be able to sign in with their current role and project assignments.`}</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="staff-access-dialog-actions">
        <button type="button" className="button" autoFocus disabled={saving} onClick={() => accessDialog.current?.close()}>Cancel</button>
        <button type="button" className="button primary" disabled={!pendingAccess || saving}
          onClick={() => { if (pendingAccess) void save({ role: pendingAccess.role, active: !pendingAccess.active }, pendingAccess); }}>
          {saving ? 'Saving…' : pendingAccess?.active ? 'Revoke access' : 'Restore access'}
        </button>
      </div>
    </dialog>
    {error && !pendingAccess && <p className="error" role="alert">{error} <button type="button" disabled={saving || loading}
      onClick={() => { setEditing(null); void load(); }}>Refresh list</button></p>}
    {notice && <p className="module-notice" role="status">{notice}</p>}
    {editing && <AccessForm key={editing === 'new' ? 'new' : editing.uid} user={user} account={editing === 'new' ? undefined : editing}
      busy={saving} onCancel={() => { setEditing(null); setError(''); }} onSave={fields => void save(fields)}/>}
    <section className="panel staff-accounts">
      <header className="panel-title">
        <h1>Staff access</h1>
        <div className="actions"><ReportButton user={user} report="staff-access"/>
          <button type="button" className="button primary" disabled={Boolean(editing) || loading}
            onClick={() => { setEditing('new'); setNotice(''); }}><Plus size={17}/> Add staff</button></div>
      </header>
      {testAccounts.length > 0 && <div className="staff-test-accounts">
        <button type="button" className="text-link" onClick={() => setShowTestAccounts(value => !value)}>
          {showTestAccounts ? 'Hide local test accounts' : 'Show local test accounts'} ({testAccounts.length})
        </button>
      </div>}
      {accounts.length > 0 && <div className="table-wrap staff-account-table"><table role="table" aria-label="Staff accounts">
        <thead><tr><th scope="col">Email</th><th scope="col">Staff member</th><th scope="col">Role</th>
          <th scope="col">Access</th><th scope="col">Project scope</th><th scope="col" className="staff-actions-heading"><span>Actions</span></th></tr></thead>
        <tbody role="rowgroup">{accounts.map(account => <tr role="row" key={account.uid}>
          <td role="cell" data-label="Email"><span className="staff-mobile-label" aria-hidden="true">Email</span><span className="staff-account-email"><Mail size={15} aria-hidden="true"/><span>{account.email ?? 'Email unavailable'}</span></span></td>
          <td role="cell" data-label="Staff member"><span className="staff-mobile-label" aria-hidden="true">Staff member</span>{account.displayName.trim().toLowerCase() === account.email?.trim().toLowerCase()
            ? <span className="form-hint" aria-label="Name matches email">—</span>
            : <strong className="staff-member-card">{account.displayName}</strong>}</td>
          <td role="cell" data-label="Role"><span className="staff-mobile-label" aria-hidden="true">Role</span><span className={`staff-role staff-role-${account.role}`}>{roleNames[account.role]}</span></td>
          <td role="cell" data-label="Access"><span className="staff-mobile-label" aria-hidden="true">Access</span><span className={`status ${account.active ? 'active' : 'inactive'}`}>{account.active ? 'Active' : 'Revoked'}</span></td>
          <td role="cell" data-label="Project scope"><span className="staff-mobile-label" aria-hidden="true">Project scope</span>{account.role === 'field' ? <>
            <span>{account.projectIds.length ? `${account.projectIds.length} assigned` : 'Unassigned'}</span>
            {!!account.territories?.length && <small>{account.territories.join(', ')}</small>}
          </> : <span className="form-hint">By role</span>}</td>
          <td role="cell" data-label="Actions">{account.uid === user.uid ? <div className="staff-account-actions staff-account-self"><span className="staff-own-account"><UserRound size={14} aria-hidden="true"/> Your account</span></div> :
            <div className="staff-account-actions">
              <button type="button" className="button staff-edit-access" disabled={Boolean(editing) || loading} aria-label={`Edit access for ${account.displayName}`}
                onClick={() => { setEditing(account); setNotice(''); }}><Pencil size={14} aria-hidden="true"/> Edit</button>
              <button type="button" className={`button staff-edit-access ${account.active ? 'staff-revoke' : 'staff-restore'}`}
                aria-label={account.active ? 'Revoke access' : 'Restore access'}
                disabled={Boolean(editing) || loading || saving}
                onClick={() => { setError(''); setNotice(''); setPendingAccess(account); accessDialog.current?.showModal(); }}>
                {account.active ? <ShieldOff size={14} aria-hidden="true"/> : <ShieldCheck size={14} aria-hidden="true"/>}
                {account.active ? 'Revoke' : 'Restore'}
              </button>
              <button type="button" className="icon-button delete-action" disabled={Boolean(editing) || loading}
                title="Delete staff account" aria-label={`Delete staff account for ${account.displayName}`}
                onClick={() => { setNotice(''); deletion.ask({ type: 'staff', id: account.uid, name: account.displayName }); }}>
                <Trash2 size={16} aria-hidden="true"/>
              </button>
            </div>}</td>
        </tr>)}</tbody>
      </table></div>}
      {loading && !page.items.length && <SkeletonTable columns={6}/>}
      {!loading && !error && !accounts.length && <Empty icon={ShieldCheck} title="No staff accounts"/>}
      {page.next && <button className="button more" disabled={loading || Boolean(editing)}
        onClick={() => { if (page.next) void load(page.next); }}>Load more staff</button>}
    </section>
  </>;
}

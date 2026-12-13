import { PortalSelect } from './PortalSelect';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Plus, ShieldCheck } from 'lucide-react';
import { roles, type Role } from '../shared/domain';
import { roleNames, type StaffAccount, type StaffProject } from '../shared/staffAccess';
import { api, type PageResult } from './client';
import { Empty, SkeletonTable, useLoad } from './ui';
import { ReportButton } from './ReportButton';

const route = '/staff-access';
type StaffChange = { role: Role; active: boolean; project?: Pick<StaffProject, 'id' | 'module'> };

function FieldProject({ user, onChange }: { user: User; onChange: (project?: StaffChange['project']) => void }) {
  const { data, error } = useLoad<StaffProject[]>(user, route + '/projects');
  if (error) return <p role="alert" className="error">{error}</p>;
  if (!data) return <p role="status" className="form-hint">Loading available projects…</p>;
  if (!data.length) return <p className="form-hint">No active projects are available to assign. This account will have no project access.</p>;
  return <div className="portal-select-field"><span>Initial project</span><PortalSelect label="Initial project" defaultValue="" onChange={value => {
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
      }}>{roles.map(value => <option value={value} key={value}>{roleNames[value]}</option>)}</PortalSelect></div>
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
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

  async function save(fields: StaffChange & { email?: string; displayName?: string }) {
    if (!editing || saving) return;
    setSaving(true);
    setNotice('');
    setError('');
    try {
      const account = editing === 'new'
        ? await api<StaffAccount>(user, route, fields)
        : await api<StaffAccount>(user, `${route}/${editing.uid}`, {
          ...fields, previous: { role: editing.role, active: editing.active },
        });
      setPage(previous => ({
        // Only the edited record changed. Apply the server response without fetching the list again.
        items: editing === 'new' ? [account, ...previous.items] : previous.items.map(item => item.uid === account.uid ? account : item),
        next: previous.next,
      }));
      setEditing(null);
      setNotice(editing === 'new' ? `Granted access to ${account.displayName}.` : `Saved access for ${account.displayName}.`);
    } catch (failure) { setError((failure as Error).message); }
    finally { setSaving(false); }
  }

  return <>
    {error && <p className="error" role="alert">{error} <button type="button" disabled={saving || loading}
      onClick={() => { setEditing(null); void load(); }}>Refresh list</button></p>}
    {notice && <p className="module-notice" role="status">{notice}</p>}
    {editing && <AccessForm key={editing === 'new' ? 'new' : editing.uid} user={user} account={editing === 'new' ? undefined : editing}
      busy={saving} onCancel={() => { setEditing(null); setError(''); }} onSave={fields => void save(fields)}/>}
    <section className="panel">
      <header className="panel-title">
        <div><h2>Staff accounts</h2><p>Assign a role or revoke access to the portal.</p></div>
        <div className="actions"><ReportButton user={user} report="staff-access"/>
          <button type="button" className="button primary" disabled={Boolean(editing) || loading}
            onClick={() => { setEditing('new'); setNotice(''); }}><Plus size={17}/> Add staff</button></div>
      </header>
      {page.items.length > 0 && <div className="table-wrap stack"><table>
        <thead><tr><th scope="col">Staff member</th><th scope="col">Role</th><th scope="col">Access</th><th scope="col">Action</th></tr></thead>
        <tbody>{page.items.map(account => <tr key={account.uid}>
          <td data-label="Staff member"><strong>{account.displayName}</strong>{account.email && <small>{account.email}</small>}</td>
          <td data-label="Role">{roleNames[account.role]}</td>
          <td data-label="Access"><span className={`status ${account.active ? 'active' : 'inactive'}`}>{account.active ? 'Active' : 'Revoked'}</span></td>
          <td data-label="Action">{account.uid === user.uid ? <span className="form-hint">Your account</span> :
            <button type="button" className="table-link" disabled={Boolean(editing) || loading} aria-label={`Edit access for ${account.displayName}`}
              onClick={() => { setEditing(account); setNotice(''); }}>Edit access</button>}</td>
        </tr>)}</tbody>
      </table></div>}
      {loading && !page.items.length && <SkeletonTable columns={4}/>}
      {!loading && !error && !page.items.length && <Empty icon={ShieldCheck} title="No staff accounts"/>}
      {page.next && <button className="button more" disabled={loading || Boolean(editing)}
        onClick={() => { if (page.next) void load(page.next); }}>Load more staff</button>}
    </section>
  </>;
}

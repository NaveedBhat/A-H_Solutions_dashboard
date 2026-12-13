import { PortalSelect } from './PortalSelect';
import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import type { ProjectAssignment } from '../shared/domain';
import type { Milestone } from '../shared/modules';
import { api } from './client';

export function ProjectHistory({ user, path, projectId, refresh }: { user: User; path: string; projectId: string; refresh: number }) {
  const [assignments, setAssignments] = useState<ProjectAssignment[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    void api<ProjectAssignment[]>(user, path + '/' + projectId + '/assignments')
      .then(result => { if (live) setAssignments(result); })
      .catch(failure => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [user, path, projectId, refresh]);
  return <details className="profile-history"><summary>Project assignment history</summary>
    {error ? <p className="error" role="alert">{error}</p> : assignments?.length ? <ul className="queue">{assignments.map(item =>
      <li key={item.id}><div><strong>{item.employeeName ?? item.employeeId}</strong>
        <span>{item.projectId === projectId ? 'Assigned to this project' : 'Reassigned to ' + item.projectTitle}</span></div>
        <small>{new Date(item.assignedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</small></li>
      )}</ul> : <p className="empty">{assignments ? 'No assignments recorded.' : 'Loading assignments…'}</p>}
  </details>;
}

export function Milestones({ items, busy, onSave }: {
  items: Milestone[]; busy: boolean; onSave?: (fields: FormData) => void;
}) {
  const [edit, setEdit] = useState<Milestone | 'new' | null>(null);
  const existing = edit === 'new' ? undefined : edit ?? undefined;
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave?.(new FormData(event.currentTarget));
  }
  return <div className="profile-history">
    <h3>Project milestones</h3>
    {items.length ? <ul className="queue">{items.map(item => <li key={item.id}>
      <div><strong>{item.title}</strong><span>{item.dueOn} · {item.status}</span></div>
      {onSave && <button type="button" className="table-link" onClick={() => setEdit(item)}>Edit milestone</button>}
    </li>)}</ul> : <p className="empty">No milestones recorded.</p>}
    {onSave && (edit ? <form key={existing?.id ?? 'new'} className="record-actions" onSubmit={save}>
      {existing && <input type="hidden" name="id" value={existing.id}/>}
      <label>Milestone<input name="title" required maxLength={120} defaultValue={existing?.title}/></label>
      <label>Due date<input type="date" name="dueOn" required defaultValue={existing?.dueOn}/></label>
      <div className="portal-select-field"><span>Milestone status</span><PortalSelect label="Milestone status" name="status" defaultValue={existing?.status}>
        <option>Planned</option><option>In progress</option><option>Completed</option>
      </PortalSelect></div>
      <button className="button primary" disabled={busy}>Save milestone</button>
      <button type="button" className="button" onClick={() => setEdit(null)}>Cancel</button>
    </form> : <button type="button" className="button" onClick={() => setEdit('new')}>Add milestone</button>)}
  </div>;
}

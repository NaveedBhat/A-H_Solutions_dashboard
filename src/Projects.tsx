import { PortalSelect } from './PortalSelect';
import { type FormEvent } from 'react';
import { Archive, ArchiveRestore, Pencil, Trash2, X } from 'lucide-react';
import type { ModuleRecord } from '../shared/modules';

type Project = ModuleRecord<'projects'>;

export function ProjectForm({ existing, codes, busy, onSave, onCancel }: {
  existing: Project | null;
  codes: (string | undefined)[];
  busy: boolean;
  onSave: (fields: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const input = existing?.input;
  const lastCode = codes.reduce((highest, code) => {
    const match = /^PRJ-(\d+)$/.exec(code ?? '');
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0);
  const suggested = 'PRJ-' + String(lastCode + 1).padStart(2, '0');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({
      ...Object.fromEntries(new FormData(event.currentTarget)),
      ...(input?.startsOn ? { startsOn: input.startsOn } : {}),
      ...(input?.endsOn ? { endsOn: input.endsOn } : {}),
    });
  }

  return <section className="panel project-editor" aria-labelledby="project-editor-title">
    <header className="panel-title">
      <h2 id="project-editor-title">{existing ? 'Edit Project' : 'Create New Project'}</h2>
      <button className="icon-button" type="button" aria-label="Close project form" onClick={onCancel} disabled={busy}><X size={19}/></button>
    </header>
    <form className="project-fields" onSubmit={submit}>
      <label>Project Code *<input name="code" required defaultValue={input?.code} placeholder={suggested}/></label>
      <label>Project Name *<input name="title" required defaultValue={input?.title} placeholder="e.g. Jio Fiber / Google Pay Revisit"/></label>
      <label>Client / Partner *<input name="client" required defaultValue={input?.client} placeholder="e.g. Reliance Jio / Google Pay"/></label>
      <label>Location *<input name="territory" required defaultValue={input?.territory} placeholder="Srinagar, J&K"/></label>
      <label>Project Manager *<input name="manager" required defaultValue={input?.manager} placeholder="Ahmad Hassan"/></label>
      <div className="portal-select-field"><span>Status *</span><PortalSelect label="Status" name="stage" required defaultValue={input?.stage ?? ''}>
        <option value="" disabled>Select status</option>
        {['Planning', 'Active', 'On hold', 'Completed'].map(stage => <option key={stage}>{stage}</option>)}
      </PortalSelect></div>
      <label className="project-full">Scope &amp; Operational Description<textarea name="notes" defaultValue={input?.notes} placeholder="Brief operational overview..." maxLength={900} rows={3}/></label>
      <div className="actions project-full">
        <button type="button" className="button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="button primary" disabled={busy}>Save Project</button>
      </div>
    </form>
  </section>;
}

const created = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

export function ProjectCards({ records, employees, busy, archived = false, onOpen, onEdit, onArchive, onRestore, onDelete }: {
  records: Project[];
  employees: { projectId?: string }[];
  busy: boolean;
  /** Archived projects show a Restore button and no Edit or Archive. */
  archived?: boolean;
  onOpen: (record: Project) => void;
  onEdit?: (record: Project) => void;
  onArchive?: (record: Project) => void;
  onRestore?: (record: Project) => void;
  onDelete?: (record: Project) => void;
}) {
  const counts = new Map<string, number>();
  for (const { projectId } of employees) {
    if (projectId) counts.set(projectId, (counts.get(projectId) ?? 0) + 1);
  }
  return <div className="project-cards">{records.map(record => {
    const { code, title, client, territory, stage, notes, manager } = record.input;
    return <article className="panel project-card" key={record.id} data-record-id={record.id}>
      <div className="project-card-meta"><span>{code}</span>{archived ? <span className="status">Archived</span> : <span className={'status ' + (stage === 'Active' ? 'active' : '')}>{stage}</span>}</div>
      <h2><button type="button" className="project-link" onClick={() => onOpen(record)}>{title}</button></h2>
      <p className="project-muted">{client} · {territory}</p>
      {notes && <p className="project-scope">{notes}</p>}
      <footer className="project-card-meta">
        <div><p>Mgr: <strong>{manager}</strong>{onEdit && <> · {counts.get(record.id) ?? 0} staff</>}</p>
          <small className="project-muted">Created {created.format(new Date(record.createdAt))}</small></div>
        <div className="actions">
          {!archived && onEdit && <button type="button" className="icon-button" title="Edit project" aria-label={'Edit ' + title} disabled={busy} onClick={() => onEdit(record)}><Pencil size={17}/></button>}
          {!archived && onArchive && <button type="button" className="icon-button" title="Archive project: hide it from this list (it can be restored)" aria-label={'Archive ' + title} disabled={busy} onClick={() => onArchive(record)}><Archive size={17}/></button>}
          {archived && onRestore && <button type="button" className="button project-restore" title="Move back to Active projects" aria-label={'Restore ' + title} disabled={busy} onClick={() => onRestore(record)}><ArchiveRestore size={16}/> Restore</button>}
          {onDelete && <button type="button" className="icon-button delete-action" title={archived ? 'Delete permanently' : 'Delete project permanently'} aria-label={'Delete ' + title} disabled={busy} onClick={() => onDelete(record)}><Trash2 size={17}/></button>}
        </div>
      </footer>
    </article>;
  })}</div>;
}

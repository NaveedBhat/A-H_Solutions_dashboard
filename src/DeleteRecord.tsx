import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { User } from 'firebase/auth';
import type { DeleteType } from '../shared/domain';
import { api } from './client';

export type DeleteTarget = { type: DeleteType; id: string; name: string; discardDraft?: true; revision?: string };

/** What the person is told will happen, in plain words. Every kind ends with the same warning. */
const consequences: Record<DeleteType, (name: string) => string> = {
  staff: name => `${name} loses staff access immediately. Their staff account and any linked Field credentials are permanently removed from the portal database.`,
  offers: name => `The offer letter for ${name} is removed, and its issued PDF is deleted from storage.`,
  employees: name => `${name} is removed together with their offer letters, agreements, payslips, experience letters, field survey letters, telecaller letters, attendance, performance and report entries, history, and all of their stored PDFs.`,
  'deployed-employees': name => `The deployment record for ${name} will be removed from the Deployed Employees register.`,
  projects: name => `The project “${name}” is removed. This only works when no employee or field account is assigned to it.`,
  government: name => `The government project “${name}” and its milestones are removed. This only works when no employee or field account is assigned to it.`,
  credentials: name => `The field account for ${name} is removed, so they can no longer sign in to the portal.`,
  agreements: name => `The agreement for ${name} is removed, and its issued PDF is deleted from storage.`,
  payslips: name => `The payslip for ${name} is removed, and its issued PDF is deleted from storage.`,
  'political-survey-telecaller': name => `The telecaller letter for ${name} is removed, and its issued PDF is deleted from storage.`,
  'field-survey': name => `The field survey letter for ${name} is removed, and its issued PDF is deleted from storage.`,
  experience: name => `The experience letter for ${name} is removed, and its issued PDF is deleted from storage.`,
  attendance: name => `The attendance entry for ${name} is removed.`,
  performance: name => `The performance entry for ${name} is removed.`,
  reports: name => `The report entry for ${name} is removed.`,
};

function DeleteDialog({ target, busy, error, onCancel, onConfirm }: {
  target: DeleteTarget; busy: boolean; error: string; onCancel: () => void; onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; if (element && !element.open) element.showModal(); }, []);
  return <dialog ref={dialog} className="delete-dialog" aria-labelledby="delete-dialog-title" aria-describedby="delete-dialog-text"
    onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <h2 id="delete-dialog-title">{target.discardDraft ? 'Discard draft permanently?' : 'Delete permanently?'}</h2>
    <p id="delete-dialog-text">{target.discardDraft ? `The draft ${target.type === 'agreements' ? 'agreement' : 'offer letter'} for ${target.name} will be permanently removed from the database.` : consequences[target.type](target.name)}</p>
    <p className="delete-dialog-warning">This cannot be undone. The Activity log records who deleted it.</p>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="delete-dialog-actions">
      <button type="button" className="button" disabled={busy} onClick={onCancel} autoFocus>Cancel</button>
      <button type="button" className="button delete-confirm" disabled={busy} onClick={onConfirm}>{busy ? 'Deleting…' : target.discardDraft ? 'Discard permanently' : 'Delete permanently'}</button>
    </div>
  </dialog>;
}

/**
 * One confirmation dialog for every delete in the portal. `ask(target)` opens it; on confirm the record is deleted on the server
 * and `onDeleted` lets the screen drop it from view. Only administrators can use it; the server refuses everyone else.
 */
export function useDelete(user: User, onDeleted: (target: DeleteTarget) => void | Promise<void>): { ask: (target: DeleteTarget) => void; dialog: ReactNode } {
  const [target, setTarget] = useState<DeleteTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function close() { setTarget(null); setError(''); }
  async function confirm() {
    if (!target) return;
    setBusy(true); setError('');
    try {
      await api(user, '/delete', { type: target.type, id: target.id, discardDraft: target.discardDraft, revision: target.revision });
      close();
      await onDeleted(target);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The record could not be deleted.');
    } finally { setBusy(false); }
  }
  return {
    ask: next => { setError(''); setTarget(next); },
    dialog: target ? <DeleteDialog key={target.id} target={target} busy={busy} error={error} onCancel={close} onConfirm={() => void confirm()}/> : null,
  };
}

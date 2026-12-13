import { useState, type FormEvent } from 'react';
import type { DocumentVersion } from '../shared/domain';

export type RevisionAction = 'reissue' | 'void' | 'discard';

/**
 * Issued documents can be reissued or voided. A document that was never issued (a draft, or one in review) can be discarded instead:
 * it leaves the register, and a copy is kept in the backup so nothing is lost.
 */
export function DocumentRevision({ record, busy, onSubmit }: {
  record: DocumentVersion & { state: string }; busy: boolean; onSubmit: (action: RevisionAction, reason: string) => void;
}) {
  const [action, setAction] = useState<RevisionAction | null>(null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action) onSubmit(action, String(new FormData(event.currentTarget).get('reason')).trim());
  }
  const labels: Record<RevisionAction, [string, string]> = {
    reissue: ['Reason for reissue', 'Create replacement draft'], void: ['Reason for voiding', 'Mark document void'], discard: ['Reason for discarding', 'Discard this document'],
  };
  if (action) return <form className="record-actions" onSubmit={submit}>
    <label>{labels[action][0]}
      <input name="reason" maxLength={500} required disabled={busy} autoFocus/>
    </label>
    <button className="button primary" disabled={busy}>{labels[action][1]}</button>
    <button type="button" className="button" disabled={busy} onClick={() => setAction(null)}>Cancel</button>
    {action === 'discard' && <p className="form-hint">The document leaves this list for good. A copy stays in the backup, and the Activity log records who discarded it and why.</p>}
  </form>;
  if (record.state === 'draft' || record.state === 'review') return <div className="record-actions">
    <button className="button" disabled={busy} onClick={() => setAction('discard')}>Discard</button>
  </div>;
  if (record.voidedAt && record.replacementId) return null;
  return <div className="record-actions">
    <button className="button" disabled={busy}
      title={record.replacementId ? 'Open the replacement already linked to this document.' : 'Create a replacement draft. The original stays in history and is marked superseded when the replacement is issued.'}
      onClick={() => record.replacementId ? onSubmit('reissue', 'Open linked replacement') : setAction('reissue')}>
      {record.replacementId ? 'Open replacement' : 'Reissue'}
    </button>
    {!record.voidedAt && <button className="button" disabled={busy}
      title="Mark this issued document as cancelled and record the reason. The document stays in history."
      onClick={() => setAction('void')}>Void</button>}
  </div>;
}

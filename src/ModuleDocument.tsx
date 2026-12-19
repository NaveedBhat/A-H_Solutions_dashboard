import { useEffect, useId, useState } from 'react';
import { X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { documentPrimaryAction, documentStatus, type OfferAction, type OfferState, type Staff } from '../shared/domain';
import { jioFiberRetainerRole, type ModuleRecord } from '../shared/modules';
import { jioFiberOfferTitle } from './offerLetterNavigation';
import { pdfBlob } from './pdfClient';
import { DocumentRevision, type RevisionAction } from './DocumentRevision';
import { DocumentPdfPreview, type PdfPreviewSource } from './ScrollablePdfPreview';
import { moduleCatalog, moduleStateLabels } from './moduleCatalog';

export function ModuleDocument({ user, staff, record, demo = false, previewOnly = false, error = '', busy = false, onUpdate, onRevision, onEdit, onClose }: {
  user: User; staff: Staff; record: ModuleRecord; demo?: boolean; previewOnly?: boolean; error?: string; busy?: boolean;
  onUpdate?: (action: OfferAction) => void; onRevision?: (action: RevisionAction, reason: string) => void;
  onEdit?: () => void; onClose: () => void;
}) {
  const titleId = useId();
  const jioFiberOffer = record.module === 'agreements' && 'position' in record.input && record.input.position === jioFiberRetainerRole;
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const [pdf, setPdf] = useState<PdfPreviewSource | null>(null);
  const [pdfError, setPdfError] = useState('');
  const role = record.module === 'payslips' && staff.role === 'payroll' ? 'hr' : staff.role;
  useEffect(() => { if (dialog && !dialog.open) dialog.showModal(); }, [dialog]);
  useEffect(() => {
    setPdf(null); setPdfError('');
    let active = true;
    let url: string | undefined;
    void pdfBlob(user, staff, { kind: demo ? 'module-demo' : 'module', record }).then(blob => {
      if (active) { url = URL.createObjectURL(blob); setPdf({ url, blob }); }
    }).catch(failure => { if (active) setPdfError(failure.message); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [user, staff, record, demo]);
  const action = documentPrimaryAction(record.state as OfferState, role, record.module === 'payslips');
  const labels = {
    submit: 'Submit for approval',
    approve: 'Approve document',
    issue: record.state === 'issuing' ? 'Retry issuance' : 'Issue document',
    'approve-and-issue': 'Approve & issue',
  };
  return <dialog className={previewOnly ? "viewer document-viewer full-pdf-viewer" : "viewer document-viewer"} ref={setDialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="panel-title"><div><h2 id={titleId}>{jioFiberOffer ? jioFiberOfferTitle : moduleCatalog[record.module].title} · {record.title}</h2><p>{demo ? 'Sample / Draft' : (record.state === 'issued' ? documentStatus(record) : moduleStateLabels[record.state]) + ' · Version ' + (record.version ?? 1)}</p></div>
      <button className="icon-button" aria-label="Close document" onClick={onClose}><X size={19}/></button>
    </header>
    {(error || pdfError) && <p className="error" role="alert">{error || pdfError}</p>}
    {(pdf || !pdfError) && <DocumentPdfPreview pdf={pdf} previewOnly={previewOnly}
      title={record.state === 'issued' ? 'Issued PDF' : 'Draft PDF preview'}/>}
    {(record.voidReason || record.revisionReason) && <p className="detail-alert">{record.voidReason ? 'Void reason' : 'Revision reason'} · {record.voidReason ?? record.revisionReason}</p>}
    {(!previewOnly || pdf) && <div className="viewer-bar">
      {!previewOnly && ['issued', 'draft', 'review'].includes(record.state) && staff.role === 'admin' && onRevision &&
        <DocumentRevision record={record} busy={busy} onSubmit={onRevision}/>}
      <footer className="viewer-footer">
        {!previewOnly && ['draft', 'issued'].includes(record.state) && onEdit && <button type="button" className="button" disabled={busy} onClick={onEdit}>{record.state === 'issued' ? (record.module === 'agreements' && !jioFiberOffer ? 'Edit agreement' : 'Edit letter') : 'Edit draft'}</button>}
        {pdf && !previewOnly && (record.module === 'field-survey' || record.module === 'political-survey-telecaller') && <a className="button" href={pdf.url} target="_blank" rel="noopener">Open to print</a>}
        {pdf && previewOnly && <a className="button" href={pdf.url} target="_blank" rel="noopener">Open PDF in new tab</a>}
        {pdf && <a className="button" download={`AH-${record.module}-${demo ? record.id : record.id.slice(0, 12)}.pdf`} href={pdf.url}>Download PDF</a>}
        {!previewOnly && action && onUpdate && <button className="button primary" disabled={busy || !pdf} onClick={() => onUpdate(action)}>
          {busy && (action === 'issue' || action === 'approve-and-issue') ? 'Issuing…' : labels[action]}
        </button>}
      </footer>
    </div>}
  </dialog>;
}

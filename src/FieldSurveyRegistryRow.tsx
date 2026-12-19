import { Download, Pencil, Trash2 } from 'lucide-react';
import { surveyDate, type SurveyLetterModule } from '../shared/fieldSurvey';
import { documentStatus } from '../shared/domain';
import type { ModuleRecord } from '../shared/modules';
import { moduleStateLabels } from './moduleCatalog';
import { PdfPreviewButton } from './PdfPreviewButton';

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const moneyFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function FieldSurveyRegistryRow({ record, telecaller, busy, onView, onPreview, onEdit, onDownload, onDelete }: {
  record: ModuleRecord<SurveyLetterModule>;
  telecaller: boolean;
  busy: boolean;
  onView: () => void; onPreview: () => void;
  onEdit?: () => void;
  onDownload?: () => void;
  onDelete?: () => void;
}) {
  const { input, state } = record;
  return <tr data-record-id={record.id}>
    <td data-label="Employee & reference"><div>
      <strong>{record.title}</strong>
      <small>{input.reference}</small>
    </div></td>
    <td data-label={telecaller ? "Role & start date" : "Role & area"}><div><strong>{input.position}</strong><small>{telecaller ? "From " + surveyDate(input.startDate) : "area" in input && input.area}</small></div></td>
    <td data-label={telecaller ? "Fixed monthly salary" : "Salary / Stipend"}><div><strong>{moneyFormat.format(input.stipend / 100)}</strong><small>{telecaller ? "Per month" : "paymentBasis" in input && input.paymentBasis}</small></div></td>
    <td data-label="Dates"><div className="agreement-dates"><small>Issue {dateFormat.format(new Date(input.date + 'T00:00:00Z'))}</small></div></td>
    <td className="agreement-date-status" data-label="Status">
      <span className={'status ' + state}>{state === 'issued' ? documentStatus(record) : moduleStateLabels[state]}</span>
    </td>
    <td data-label="Actions"><div className="agreement-registry-action">
      <div className="actions">
        <button type="button" className="button" onClick={onView} disabled={busy}>View</button>
        <PdfPreviewButton documentName={record.title} onClick={onPreview} disabled={busy}/>
        {onEdit && <button type="button" className="icon-button" title="Edit letter" aria-label={'Edit letter for ' + record.title} onClick={onEdit} disabled={busy}><Pencil size={15} aria-hidden="true"/></button>}
        {onDownload && <button type="button" className="icon-button agreement-download" title="Download PDF" aria-label="Download PDF" onClick={onDownload} disabled={busy}><Download size={17} aria-hidden="true"/></button>}
        {onDelete && <button type="button" className="icon-button delete-action" title="Delete letter" aria-label={'Delete ' + record.title} onClick={onDelete} disabled={busy}><Trash2 size={17} aria-hidden="true"/></button>}
      </div>
    </div></td>
  </tr>;
}

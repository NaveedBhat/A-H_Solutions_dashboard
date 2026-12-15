import { Eye } from 'lucide-react';

export function PdfPreviewButton({ documentName, onClick, disabled }: {
  documentName: string; onClick: () => void; disabled?: boolean;
}) {
  return <button type="button" className="icon-button pdf-preview-button" aria-label={'Preview PDF for ' + documentName}
    title="Preview PDF" aria-haspopup="dialog" disabled={disabled} onClick={onClick}>
    <Eye size={17} aria-hidden="true"/>
  </button>;
}

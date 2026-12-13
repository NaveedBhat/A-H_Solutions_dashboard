import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Download, FileText } from 'lucide-react';
import { request } from './client';
import { saveFile } from './csv';
import { shortDate, useLoad } from './ui';

const endpoint = '/employee-portal/documents';
const titles = { offers: 'Offer letter', agreements: 'Agreement', payslips: 'Payslip' };
type EmployeeDocument = { id: string; kind: keyof typeof titles; issuedAt?: string };

export function EmployeeDocuments({ user }: { user: User }) {
  const { data, error } = useLoad<EmployeeDocument[]>(user, endpoint);
  const [downloading, setDownloading] = useState('');
  const [downloadError, setDownloadError] = useState('');

  async function download(document: EmployeeDocument) {
    setDownloading(document.id);
    setDownloadError('');
    try {
      const response = await request(user, `${endpoint}/${document.kind}/${encodeURIComponent(document.id)}`);
      saveFile(`AH-${titles[document.kind].replaceAll(' ', '-')}-${document.id}.pdf`, await response.blob());
    } catch (failure) {
      setDownloadError(failure instanceof Error ? failure.message : 'Could not download this document.');
    } finally {
      setDownloading('');
    }
  }

  return <section className="employee-panel employee-documents" aria-labelledby="employee-documents-title">
    <header><h2 id="employee-documents-title">My documents</h2></header>
    {(error || downloadError) && <p role="alert" className="error">{error || downloadError}</p>}
    {!error && (!data ? <p role="status">Loading documents…</p> : data.length === 0 ? <p>No issued documents yet.</p> :
      <ul>{data.map(document => <li key={document.kind + document.id}>
        <FileText size={18} aria-hidden="true"/>
        <div><strong>{titles[document.kind]}</strong>
          {document.issuedAt && <time dateTime={document.issuedAt}>{shortDate(document.issuedAt)}</time>}</div>
        <button type="button" className="button" disabled={Boolean(downloading)} onClick={() => void download(document)}>
          <Download size={15} aria-hidden="true"/> {downloading === document.id ? 'Downloading…' : 'Download'}
        </button>
      </li>)}</ul>)}
  </section>;
}

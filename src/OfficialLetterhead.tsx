import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { companyStamp } from './pdfClient';
import { ScrollablePdfPreview, type PdfPreviewSource } from './ScrollablePdfPreview';
import { Download, Printer, RotateCcw } from 'lucide-react';
import { eventDuration, eventLetterContent, eventLetterDefaults, type EventLetter } from '../documents/eventLetter';

const fields = [
  ['recipient', 'Recipient Title', 'text', 110],
  ['office', 'Recipient Office', 'text', 135],
  ['name', 'Divisional Commissioner Name (optional)', 'text', 85],
  ['date', 'Letter Issue Date', 'date'],
  ['reference', 'Reference / Letter No.', 'text', 42],
  ['event', 'Event Title / Name', 'text', 125],
  ['start', 'Event Start Date', 'date'],
  ['end', 'Event End Date', 'date'],
  ['venue', 'Specific Venue and Full Address', 'text', 125],
] as const;

function readDraft(key: string): EventLetter {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved && Object.keys(eventLetterDefaults).every(field => typeof saved[field] === 'string')) {
      const { subject, body, ...details } = saved;
      return { ...details, ...(typeof subject === 'string' ? { subject } : {}), ...(typeof body === 'string' ? { body } : {}) };
    }
  } catch { /* A new draft is available if local storage cannot be read. */ }
  return eventLetterDefaults;
}

export function OfficialLetterhead({ user, canStamp }: { user: User; canStamp: boolean }) {
  const storageKey = 'ah-event-letter:' + user.uid;
  const stampRequest = useRef<Promise<Uint8Array> | undefined>(undefined);
  const [letter, setLetter] = useState(() => readDraft(storageKey));
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<{ letter: EventLetter; pdf?: PdfPreviewSource; error?: string; overflow?: boolean }>();
  const pdf = preview?.letter === letter ? preview.pdf : undefined;
  const pdfUrl = pdf?.url;
  const error = preview?.letter === letter ? preview.error : undefined;
  const content = eventLetterContent(letter);
  const duration = eventDuration(letter);
  const valid = duration > 0 && Boolean(content.subject.trim() && content.paragraphs.length) && fields.every(([key]) => key === 'name' || letter[key].trim());
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(letter)); setSaved(true); }
    catch { setSaved(false); }
  }, [letter, storageKey]);

  useEffect(() => {
    if (!valid) return;
    let active = true;
    let url: string | undefined;
    const timer = window.setTimeout(async () => {
      try {
        const { eventLetterPdf, EventLetterOverflow } = await import('../documents/eventLetterPdf');
        if (canStamp && !stampRequest.current) {
          stampRequest.current = companyStamp(user).catch(error => {
            stampRequest.current = undefined;
            throw error;
          });
        }
        const stamp = canStamp ? await stampRequest.current : undefined;
        const pdf = await eventLetterPdf(letter, stamp).catch((failure: unknown) => {
          if (!(failure instanceof EventLetterOverflow)) throw failure;
          if (active) setPreview({ letter, error: failure.message, overflow: true });
        });
        if (!pdf) return;
        if (!active) return;
        url = URL.createObjectURL(pdf);
        setPreview({ letter, pdf: { url, blob: pdf } });
      } catch (failure) {
        if (active) setPreview({ letter, error: (failure as Error).message });
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [letter, valid, user, canStamp]);

  const filename = (letter.reference.replace(/[^a-z0-9-]/gi, '-') || 'AH-event-letter') + '.pdf';

  return <section className="official-letterhead">
    <header className="module-intro employee-intro agreement-intro"><div>
      <h1>Official Letterhead</h1><p>Prepare an event permission request for the Divisional Commissioner.</p>
    </div><div className="actions">
      <button className="button" onClick={() => { if (window.confirm('Reset this letter to the example details?')) { setLetter(eventLetterDefaults); } }}>
        <RotateCcw size={16}/> Reset Defaults
      </button>
      {pdfUrl ? <a className="button" href={pdfUrl} target="_blank" rel="noopener"><Printer size={16}/> Print A4</a>
        : <button className="button" disabled><Printer size={16}/> Print A4</button>}
    </div></header>
    <form className="panel record-form experience-form official-letterhead-form" onSubmit={event => event.preventDefault()}>
      <div className="letter-form-heading"><h2>Letter Details</h2>{saved && <small>Saved on this device</small>}</div>
      <div className="event-letter-fields">
        {fields.map(([key, label, type, maxLength]) => <label key={key} className={['recipient', 'office', 'name', 'event', 'venue'].includes(key) ? 'event-letter-wide' : undefined}>
          {label}<input type={type} required={key !== 'name'} value={letter[key]} maxLength={maxLength}
            placeholder={key === 'name' ? 'e.g. Shri A. Sharma, IAS' : key === 'venue' ? 'Venue and full address' : undefined}
            min={key === 'end' ? letter.start : undefined}
            onChange={event => setLetter({ ...letter, [key]: event.target.value })}/>
        </label>)}
        <label>Duration (Days)<input readOnly value={duration || ''}/></label>
      </div>
      <label>Additional Details (optional)<textarea rows={3} maxLength={450} value={letter.note}
        placeholder="e.g. Expected attendance or event timings"
        onChange={event => setLetter({ ...letter, note: event.target.value })}/></label>
      <label>Subject<input value={content.subject} maxLength={220} required
        onChange={event => setLetter({ ...letter, subject: event.target.value })}/></label>
      <label>Letter Body<textarea className="letterhead-body-input" rows={8} maxLength={2600} required
        value={letter.body ?? content.paragraphs.join('\n\n')}
        onChange={event => setLetter({ ...letter, body: event.target.value })}/></label>
      {letter.body !== undefined && <div className="event-letter-wording-options">
        <small>The custom body replaces the generated wording. Update any dates, venue, or additional details in the body as needed.</small>
        <button type="button" className="button" onClick={() => setLetter({ ...letter, body: undefined })}>Use generated body</button>
      </div>}
      {error && <div className="error" role="alert">
        {preview?.overflow && <strong>This letter exceeds one A4 page. </strong>}{error}
      </div>}
      {pdfUrl ? <a className="button primary experience-save" href={pdfUrl} download={filename}><Download size={16}/> Download Letterhead PDF</a>
        : <button className="button primary experience-save" disabled><Download size={16}/> Download Letterhead PDF</button>}
    </form>
    <section className="event-letter-preview letterhead-pdf-preview" aria-labelledby="event-letter-preview-title">
      <h2 id="event-letter-preview-title">A4 PDF Preview</h2>
      {pdf ? <ScrollablePdfPreview blob={pdf.blob} title="A4 letterhead PDF preview"/>
        : error ? <p>PDF preview unavailable. Review the message in Letter Details.</p> : <p role="status">{valid ? 'Preparing the A4 preview…' : 'Complete the required letter details to preview the PDF.'}</p>}
    </section>
  </section>;
}

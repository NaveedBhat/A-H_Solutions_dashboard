import { PortalSelect } from './PortalSelect';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { api } from './client';
import { buildPdf } from './pdfClient';
import { sampleAgreement, sampleExperience, sampleOffer } from '../documents/templateSamples';
import { agreementRoles, jioFiberRetainerRole } from '../shared/modules';
import { changedOnly, tagHelp, templateDocs, templateProblem, templateSections, type TemplateDoc, type TemplateOverrides, type TemplateSection, type TemplateSet } from '../documents/templates';
import { ReportButton } from './ReportButton';
import { DocumentPdfPreview, useNarrowPdfLayout, type PdfPreviewSource } from './ScrollablePdfPreview';

type State = { id: TemplateDoc; version: number; overrides: TemplateOverrides; publishedAt?: string; publishedBy?: string; draft: TemplateOverrides | null; draftAt?: string; draftBy?: string };
type History = { id: string; doc: TemplateDoc; version: number; publishedAt: string; publishedBy: string; note: string };
/** True while the editor holds changes that are not saved; the workspace asks before leaving the screen. */
export const unsavedWording = { current: false };
type Loaded = { states: Record<TemplateDoc, State>; history: History[] };
const docs = Object.keys(templateDocs) as TemplateDoc[];
const when = (iso?: string) => iso ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '';

/** Administrators edit the wording of documents here. Edits stay a draft until published, and every publish is kept as a numbered version. */
export function TemplateEditor({ user, initialDoc = 'offer' }: { user: User; initialDoc?: TemplateDoc }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [doc, setDoc] = useState<TemplateDoc>(initialDoc);
  const [work, setWork] = useState<TemplateOverrides>({});
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState<PdfPreviewSource | null>(null);
  const narrow = useNarrowPdfLayout();
  const [role, setRole] = useState<(typeof agreementRoles)[number]>(agreementRoles[0]);
  const [publishing, setPublishing] = useState(false);
  const focused = useRef<HTMLTextAreaElement | null>(null);

  const load = useCallback(async () => {
    const loaded = await api<Loaded>(user, '/templates');
    setData(loaded); return loaded;
  }, [user]);
  useEffect(() => { void load().catch(failure => setError((failure as Error).message)); }, [load]);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);
  useEffect(() => { if (data) { const state = data.states[doc]; setWork(state.draft ?? state.overrides); setDirty(false); setPdf(null); setPublishing(false); } }, [data, doc]);
  useEffect(() => { unsavedWording.current = dirty; return () => { unsavedWording.current = false; }; }, [dirty]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!data) return <section className="panel"><p className={error ? 'error' : 'empty'} role={error ? 'alert' : 'status'}>{error || 'Loading document wording…'}</p></section>;
  const state = data.states[doc];
  const fixedRetainership = doc === 'agreement' && role === jioFiberRetainerRole;
  const sections = fixedRetainership ? [] : templateSections.filter(section => section.doc === doc && (!section.agreementRoles || section.agreementRoles.includes(role)));
  const itemsOf = (section: TemplateSection) => work[section.id] ?? section.defaults;
  const setItems = (section: TemplateSection, items: string[]) => { setWork({ ...work, [section.id]: items }); setDirty(true); setMessage(''); };
  const problem = templateProblem(doc, changedOnly(work));

  async function run(task: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('');
    try { await task(); } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
  }
  const saveDraft = () => run(async () => {
    await api(user, `/templates/${doc}/draft`, { overrides: changedOnly(work) });
    await load(); setMessage('Draft saved. It is not live until you publish it.');
  });
  async function sampleBytes(previewRole = role) {
    const overrides = { offer: {}, agreement: {}, experience: {}, [doc]: changedOnly(work) } as Record<TemplateDoc, TemplateOverrides>;
    const set: TemplateSet = { versions: { offer: 0, agreement: 0, experience: 0 }, overrides };
    const source = doc === 'offer' ? { kind: 'offers' as const, record: sampleOffer }
      : doc === 'agreement' ? { kind: 'module' as const, record: sampleAgreement(previewRole) }
        : { kind: 'module' as const, record: sampleExperience };
    return buildPdf(source, true, undefined, set);
  }
  const preview = () => run(async () => {
    const blob = new Blob([await sampleBytes()], { type: 'application/pdf' });
    setPdf({ blob, url: URL.createObjectURL(blob) });
  });
  const publish = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const note = String(new FormData(event.currentTarget).get('note') ?? '');
    return run(async () => {
      // A document that cannot be built must never go live, so the wording is test-built first.
      for (const checked of doc === 'agreement' ? agreementRoles : [role]) await sampleBytes(checked);
      await api(user, `/templates/${doc}/draft`, { overrides: changedOnly(work) });
      await api(user, `/templates/${doc}/publish`, { note });
      await load(); setMessage('Published. New and re-opened documents now use this wording. Documents already issued are not changed.');
    });
  };
  const discard = () => run(async () => { await api(user, `/templates/${doc}/discard`, {}); await load(); setMessage('Draft discarded.'); });
  const restore = (version: number) => run(async () => {
    await api(user, `/templates/${doc}/restore`, { version }); await load();
    setMessage(version ? `Version ${version} loaded as a draft. Review it, then publish.` : 'Original wording loaded as a draft. Review it, then publish.');
  });
  const insertTag = (tag: string) => {
    const box = focused.current; if (!box?.isConnected) { setError('Click inside a paragraph first, then choose a tag.'); return; }
    const start = box.selectionStart, end = box.selectionEnd;
    const next = box.value.slice(0, start) + `{{${tag}}}` + box.value.slice(end);
    const sectionId = box.dataset.section ?? '', index = Number(box.dataset.index), field = box.dataset.field;
    const section = templateSections.find(item => item.id === sectionId); if (!section) return;
    const items = [...itemsOf(section)];
    if (field === 'text') { const [heading] = items[index].split('\n'); items[index] = `${heading}\n${next}`; }
    else if (field === 'heading') { const [, ...rest] = items[index].split('\n'); items[index] = [next, ...rest].join('\n'); }
    else items[index] = next;
    setError('');
    setItems(section, items);
  };

  const track = (event: React.FocusEvent<HTMLTextAreaElement>) => { focused.current = event.currentTarget; };
  const history = data.history.filter(item => item.doc === doc);

  return <section className="panel template-editor">
    <header className="panel-title"><div><h1>Document wording</h1><p>Save a draft, preview the PDF, then publish the wording when it’s ready.</p></div>
      <div className="actions"><ReportButton user={user} report="document-wording" label="Download history (CSV)"/>
        {doc === 'agreement' && <a className="button" href="#agreements">Back to Agreements</a>}</div></header>
    <div className="template-tabs" role="tablist">{docs.map(key => <button key={key} role="tab" aria-selected={key === doc} className={key === doc ? 'tab active' : 'tab'}
      onClick={() => { if (!dirty || window.confirm('You have unsaved changes. Leave without saving?')) setDoc(key); }}>{templateDocs[key].title}</button>)}</div>
    <div className="template-body">
      <p className="template-note">{templateDocs[doc].description}</p>
      <p className="template-status">Live wording: {state.version ? `version ${state.version}, published ${when(state.publishedAt)} by ${state.publishedBy}` : 'original wording'}.
        {state.draft && <> <strong>Unpublished draft</strong> saved {when(state.draftAt)} by {state.draftBy}.</>}{dirty && <> <strong>You have unsaved changes.</strong></>}</p>
      {doc === 'agreement' && <div className="portal-select-field template-role"><span>Agreement role</span><PortalSelect label="Agreement role" value={role} onChange={value => {
          const chosen = agreementRoles.find(item => item === value);
          if (chosen) { setRole(chosen); setPdf(null); focused.current = null; }
        }}>{agreementRoles.map(item => <option key={item}>{item}</option>)}</PortalSelect></div>}
      {fixedRetainership && <p className="template-note">JioFiber Telecalling Retainership uses the wording from its reference agreement.</p>}
      {sections.length > 0 && <details className="template-tags"><summary>Tags you can use (click inside a paragraph, then choose one)</summary>
        <div>{[...new Set(sections.flatMap(section => section.tags))].map(tag => <button type="button" className="tag" key={tag} title={tagHelp[tag]} onMouseDown={event => event.preventDefault()} onClick={() => insertTag(tag)}>{`{{${tag}}}`} <small>{tagHelp[tag]}</small></button>)}</div>
        <p>Tags are replaced with the person's real details when the document is made. Salary figures and payouts are always generated and cannot be typed here.</p></details>}

      {sections.map(section => {
        const items = itemsOf(section);
        const changed = JSON.stringify(items) !== JSON.stringify(section.defaults);
        return <details className="template-section" key={section.id} open={!narrow}>
          <summary>{section.title}{changed && <em> · edited</em>}</summary>
          <div className="template-section-content">
          <p className="template-help">{section.help}</p>
          {items.map((item, index) => {
            const [heading, ...rest] = item.split('\n');
            const move = (to: number) => { const next = [...items]; [next[index], next[to]] = [next[to], next[index]]; setItems(section, next); };
            return <div className="template-item" key={index}>
              {section.kind === 'pairs' ? <>
                <label>Heading<textarea rows={1} data-section={section.id} data-index={index} data-field="heading" value={heading} onFocus={track}
                  onChange={event => setItems(section, items.map((entry, at) => at === index ? [event.target.value.replace(/\n/g, ' '), ...rest].join('\n') : entry))}/></label>
                <label>Text<textarea rows={4} data-section={section.id} data-index={index} data-field="text" value={rest.join('\n')} onFocus={track}
                  onChange={event => setItems(section, items.map((entry, at) => at === index ? `${heading}\n${event.target.value}` : entry))}/></label>
              </> : <label><span className="visually-hidden">Paragraph {index + 1}</span>
                <textarea rows={Math.min(12, Math.max(3, Math.ceil(item.length / 70) + 1))} data-section={section.id} data-index={index} value={item} onFocus={track}
                  onChange={event => setItems(section, items.map((entry, at) => at === index ? event.target.value : entry))}/></label>}
              <div className="template-item-tools">
                <button type="button" className="button" disabled={index === 0} onClick={() => move(index - 1)} aria-label="Move up">↑</button>
                <button type="button" className="button" disabled={index === items.length - 1} onClick={() => move(index + 1)} aria-label="Move down">↓</button>
                <button type="button" className="button" onClick={() => { if (window.confirm('Remove this paragraph from the document?')) setItems(section, items.filter((_, at) => at !== index)); }}>Remove</button>
              </div>
            </div>;
          })}
          <div className="template-section-tools">
            <button type="button" className="button" onClick={() => setItems(section, [...items, section.kind === 'pairs' ? 'New heading:\nNew text.' : 'New paragraph.'])}>Add {section.kind === 'pairs' ? 'clause' : 'paragraph'}</button>
            {changed && <button type="button" className="button" onClick={() => setItems(section, section.defaults)}>Reset this section to original</button>}
          </div>
          </div>
        </details>;
      })}

      {problem && <p className="error" role="alert">{problem}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="success" role="status">{message}</p>}
      <div className="template-actions">
        <button className="button" disabled={busy} onClick={preview}>Preview PDF</button>
        <button className="button" disabled={busy || !dirty || !!problem} onClick={saveDraft}>Save draft</button>
        <button className="button primary" disabled={busy || !!problem || (!dirty && !state.draft)} onClick={() => setPublishing(true)}>Publish…</button>
        {(state.draft || dirty) && <button className="button" disabled={busy} onClick={() => state.draft ? void discard() : (setWork(state.overrides), setDirty(false))}>Discard changes</button>}
      </div>
      {publishing && <form className="template-publish" onSubmit={publish}>
        <p><strong>Publish this wording?</strong> Every new or re-opened {templateDocs[doc].title.toLowerCase()} will use it straight away. Documents already issued keep their original wording. Have the new wording checked before you publish.</p>
        <label>What changed (shown in the history)<input name="note" maxLength={300} placeholder="For example: notice period changed to 60 days"/></label>
        <div className="template-actions"><button className="button primary" disabled={busy}>Publish version {state.version + 1}</button><button type="button" className="button" onClick={() => setPublishing(false)}>Cancel</button></div>
      </form>}
      {pdf && <div className="template-preview">
        <header className="template-preview-header"><p>Preview with sample details. Nothing here is saved or issued.</p>
          <a className="button" href={pdf.url} target="_blank" rel="noopener">Open PDF in new tab</a></header>
        <DocumentPdfPreview pdf={pdf} title="Preview of the document with your edits" previewOnly={false}/>
      </div>}

      <h3>History</h3>
      {history.length ? <ul className="template-history">{history.map(item => <li key={item.id}>
        <span><strong>Version {item.version}</strong> · {when(item.publishedAt)} · {item.publishedBy}{item.note && <> · {item.note}</>}{item.version === state.version && <em> · live</em>}</span>
        <button className="button" disabled={busy} onClick={() => restore(item.version)}>Load as draft</button></li>)}</ul>
        : <p className="empty">Nothing published yet. The original wording is in use.</p>}
      {state.version > 0 && <button className="button" disabled={busy} onClick={() => restore(0)}>Load the original wording as a draft</button>}
    </div>
  </section>;
}

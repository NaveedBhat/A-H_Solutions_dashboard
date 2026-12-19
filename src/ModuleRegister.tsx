import { jioFiberOfferTitle, offerLetterTab } from './offerLetterNavigation';
import { formatEmployeeTime } from './employeeTime';
import { PortalSelect } from './PortalSelect';
import { AdminAttendanceMonthly } from './AdminAttendanceMonthly';
import { AdminAttendanceToday } from './AdminAttendanceToday';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Archive, ArrowUpRight, CalendarCheck, CircleCheck, Download, FilePenLine, FileText, History, Plus, Pencil, Search, Trash2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { businessDate, documentStatus, isDocumentHistory, formatMoney, type Staff } from '../shared/domain';
import { isSurveyLetterModule } from '../shared/fieldSurvey';
import type { AgreementEmployee } from './AgreementForm';
import { governmentAgreementRole, jioFiberRetainerRole, agreementRoles, attendanceStatuses, attendanceWorkLocations, formatWorkedHours, canCreateModule, canReadModule, isDocumentModule, isFieldLeader, type DesignationTemplate, type ModuleKey, type ModuleRecord } from '../shared/modules';
import { useSearch } from './useSearch';
import { Empty, SkeletonTable } from './ui';
import { api, type PageResult } from './client';
import { finishIssue, pdfBlob } from './pdfClient';
import { ModuleForm, performanceAchievement, performancePercentage, performanceThreshold, type AttendanceClockStatus, type ModuleOptions } from './ModuleForm';
import type { RevisionAction } from './DocumentRevision';
import { ModuleDocument } from './ModuleDocument';
import { PdfPreviewButton } from './PdfPreviewButton';
export { ModuleDocument } from './ModuleDocument';
import { PayrollRun } from './PayrollRun';
import { Milestones, ProjectHistory } from './ProjectHistory';
import { moduleCatalog, moduleStateLabels, recordValue } from './moduleCatalog';
import { AgreementRegistryRow } from './AgreementRegistryRow';
import { FieldSurveyRegistryRow } from './FieldSurveyRegistryRow';
import { ProjectCards, ProjectForm } from './Projects';
import { useDelete } from './DeleteRecord';
import { ReportButton } from './ReportButton';

const emptyPage = { items: [], next: null };
const emptyOptions = { employees: [], projects: [] };
const formatAttendanceDate = (date: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'));
const statusBadge = (state: ModuleRecord['state']) => <span className={'status ' + state}>{moduleStateLabels[state]}</span>;

export function ModuleRegister({ module, user, staff, queue, openNewProject = false, governmentOnly = false, jioFiberOffer = false, documentHistory: historyRequested = false, templateEditingHeld = false }: { module: ModuleKey; user: User; staff: Staff; queue: string; openNewProject?: boolean; governmentOnly?: boolean; jioFiberOffer?: boolean; documentHistory?: boolean; templateEditingHeld?: boolean }) {
  const config = moduleCatalog[module];
  const agreementRegistry = module === 'agreements';
  const documentRegister = isDocumentModule(module);
  const documentHistory = documentRegister && historyRequested;
  const fieldSurvey = isSurveyLetterModule(module);
  const canReviseByEditing = agreementRegistry || fieldSurvey;
  const telecaller = module === 'political-survey-telecaller';
  const pageTitle = jioFiberOffer ? jioFiberOfferTitle : config.title;
  const createLabel = jioFiberOffer ? 'New JioFiber offer letter' : fieldSurvey
    ? (telecaller ? 'New Political Survey Telecaller letter' : 'New Field Election Survey letter') : config.create;
  const compactDocumentRegistry = agreementRegistry || fieldSurvey;
  const projects = module === 'projects';
  const experience = module === 'experience';
  const payslips = module === 'payslips';
  const credentials = module === 'credentials';
  const attendance = module === 'attendance';
  const performance = module === 'performance';
  const certificateRegister = experience || payslips;
  const showExperienceForm = (certificateRegister || performance || credentials) && canCreateModule(module, staff.role);
  const registry = useRef<HTMLElement>(null);
  const allowed = canReadModule(module, staff.role, staff.uid);
  const [data, setData] = useState<PageResult<ModuleRecord>>(emptyPage);
  const [options, setOptions] = useState<ModuleOptions>(emptyOptions);
  const [selected, setSelected] = useState<ModuleRecord | null>(null);
  const [previewOnly, setPreviewOnly] = useState(false);
  const viewingSample = Boolean(selected && selected.localReference);
  const [form, setForm] = useState<'create' | 'edit' | null>(() => openNewProject && module === 'projects' && canCreateModule(module, staff.role) ? 'create' : null);
  const [loading, setLoading] = useState(allowed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [accountStatus, setAccountStatus] = useState('active');
  const [attendanceView, setAttendanceView] = useState<'today' | 'review' | 'all' | 'monthly'>(queue ? 'review' : 'today');
  const monthlyAttendance = attendance && attendanceView === 'monthly' && staff.role === 'admin';
  const [attendanceReview, setAttendanceReview] = useState(queue === 'correction' || queue === 'submitted' ? queue : '');
  const today = businessDate();
  const [filters, setFilters] = useState(governmentOnly ? 'position=' + encodeURIComponent(governmentAgreementRole) : '');
  const [assignmentRefresh, setAssignmentRefresh] = useState(0);
  const [milestoneRefresh, setMilestoneRefresh] = useState(0);
  const loadBenchmark = useCallback((employeeId: string, period: string) =>
    api<{ target: number; completed: number; notes: string } | null>(user, '/modules/performance/benchmark?' + new URLSearchParams({ employee: employeeId, period })), [user]);
  const path = '/modules/' + module;
  const selectedStates = credentials ? accountStatus : attendance ? (attendanceView === 'review' ? attendanceReview || 'submitted,correction' : attendanceReview) : queue;
  const states = selectedStates ? 'states=' + encodeURIComponent(selectedStates) : '';
  const documentPath = governmentOnly ? '#government' : offerLetterTab(jioFiberOffer ? 'jiofiber-offer' : module)?.href ?? '#' + module;
  const historyPath = documentPath + (documentPath.includes('?') ? '&' : '?') + 'view=history';
  const documentView = documentRegister ? 'view=' + (documentHistory ? 'history' : 'current') : '';
  const scopedFilters = new URLSearchParams(filters);
  if (jioFiberOffer) scopedFilters.set('position', jioFiberRetainerRole);
  else if (agreementRegistry && !governmentOnly) scopedFilters.set('excludePosition', jioFiberRetainerRole);
  if (attendance && attendanceView === 'today') {
    scopedFilters.set('from', today);
    scopedFilters.set('to', today);
  }
  if (attendance && attendanceView === 'review') scopedFilters.set('review', 'closed');
  const searchParams = [scopedFilters.toString(), states, documentView].filter(Boolean).join('&');
  const listPath = searchParams ? path + '?' + searchParams : path;
  const filterable = ['attendance', 'reports'].includes(module);
  const [searchRevision, setSearchRevision] = useState(0);
  const [listRevision, setListRevision] = useState(0);
  const searched = useSearch<ModuleRecord>(user, listPath, allowed ? search : '', false, searchRevision);

  useEffect(() => {
    const needsPerformanceLabels = performance && staff.role === 'tl';
    if (!allowed || isFieldLeader(staff) || (!filterable && !projects && !showExperienceForm && !governmentOnly && !needsPerformanceLabels)) return;
    let current = true;
    void api<ModuleOptions>(user, path + '/options').then(result => { if (current) setOptions(result); })
      .catch(failure => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [allowed, filterable, projects, showExperienceForm, governmentOnly, performance, path, user, staff]);

  useEffect(() => {
    if (!allowed || monthlyAttendance) return;
    let current = true;
    setLoading(true); setError('');
    void api<PageResult<ModuleRecord>>(user, listPath).then(result => {
      if (current) setData(result);
    }).catch(failure => { if (current) setError(failure.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [allowed, listPath, listRevision, monthlyAttendance, user]);

  const loadAgreementEmployeeCode = useCallback(() => api<{ code: string }>(user, '/employees/next-code'), [user]);
  const checkAgreementEmployeeCode = useCallback((code: string) =>
    api<{ occupied: boolean }>(user, '/employees/code-availability?' + new URLSearchParams({ code })), [user]);

  const loadAgreementReference = useCallback((year: string) =>
    api<{ reference: string }>(user, path + '/next-reference?' + new URLSearchParams({ year })), [user, path]);
  const loadSurveyReference = useCallback((year?: string) =>
    api<{ reference?: string; employeeCode: string }>(user, path + '/next-reference' + (year ? '?year=' + encodeURIComponent(year) : '')), [user, path]);
  const checkSurveyReference = useCallback((reference: string, exclude?: string, source?: string) => {
    const params = new URLSearchParams({ reference });
    if (exclude) params.set('exclude', exclude);
    if (source) params.set('source', source);
    return api<{ occupied: boolean }>(user, path + '/reference-availability?' + params);
  }, [user, path]);
  const checkSurveyEmployeeCode = useCallback((code: string) =>
    api<{ occupied: boolean }>(user, path + '/employee-code-availability?code=' + encodeURIComponent(code)), [user, path]);

  async function mutate(action: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  function upsert(record: ModuleRecord) {
    setData(previous => ({
      ...previous,
      items: previous.items.some(item => item.id === record.id)
        ? previous.items.map(item => item.id === record.id ? record : item)
        : [record, ...previous.items],
    }));
    setSelected(record);
    if (attendance) setSearchRevision(value => value + 1);
    if (performance || attendance) setRemovedRecords(previous => new Set([...previous].filter(id => id !== record.id)));
  }

  const attendanceClock = useMemo(() => ({
    load: (employeeId: string, date: string) => api<AttendanceClockStatus>(user, '/modules/attendance/clock?' + new URLSearchParams({ employee: employeeId, date })),
    open: (record: ModuleRecord<'attendance'>) => { setForm(null); setSelected(record); },
  }), [user]);

  function startForm(mode: 'create' | 'edit', record?: ModuleRecord) {
    void mutate(async () => {
      const [formOptions, fresh] = await Promise.all([
        api<ModuleOptions>(user, path + '/options'),
        mode === 'edit' && record && canReviseByEditing ? api<ModuleRecord>(user, `${path}/${record.id}/record`) : record,
      ]);
      const editable = canReviseByEditing && fresh?.state === 'issued' && fresh.replacementId
        ? await api<ModuleRecord>(user, `${path}/${fresh.replacementId}/record`) : fresh;
      if (canReviseByEditing && editable && !canEditDocument(editable)) {
        throw new Error('This version is no longer available to edit. Reopen the current document.');
      }
      setOptions(formOptions);
      setSelected(editable ?? null);
      setForm(mode);
      if (performance || attendance) requestAnimationFrame(() => document.querySelector(performance ? '.performance-form' : '.attendance-form')?.scrollIntoView({ block: 'start' }));
    });
  }

  const [removedRecords, setRemovedRecords] = useState<ReadonlySet<string>>(new Set());

  const del = useDelete(user, target => {
    setRemovedRecords(previous => new Set([...previous, target.id]));
    setData(previous => ({ ...previous, items: previous.items.filter(item => item.id !== target.id) }));
    if (selected?.id === target.id) { setSelected(null); setForm(null); }
    if (documentRegister || attendance) setSearchRevision(value => value + 1);
    if (documentRegister && (target.discardDraft || data.items.some(record => record.id === target.id && record.replacesId))) setListRevision(value => value + 1);
    setNotice(target.discardDraft ? 'Draft discarded permanently.' : 'Deleted permanently.');
  });
  const askDelete = (record: ModuleRecord) => del.ask({ type: module, id: record.id, name: record.title });

  function removePerformance(record: ModuleRecord<'performance'>) {
    if (!window.confirm(`Remove the performance entry for ${record.title} (${record.input.period})?`)) return;
    void mutate(async () => {
      await api<{ removed: true }>(user, `${path}/${record.id}/action`, {
        action: 'remove-performance', fields: { updatedAt: record.updatedAt },
      });
      setRemovedRecords(previous => new Set([...previous, record.id]));
      setData(previous => ({ ...previous, items: previous.items.filter(item => item.id !== record.id) }));
      if (selected?.id === record.id) {
        setSelected(null);
        setForm(null);
      }
      setNotice('Performance entry removed.');
    });
  }

  function archiveProject(record: ModuleRecord<'projects'>) {
    if (!window.confirm(`Archive "${record.title}"?\n\nIt moves out of this list into Projects → Archived, where you can restore it or delete it permanently. Its employees, assignments and records are kept.`)) return;
    void mutate(async () => {
      await api<ModuleRecord>(user, `${path}/${record.id}/action`, { action: 'archive-project' });
      setData(previous => ({ ...previous, items: previous.items.filter(item => item.id !== record.id) }));
      setSelected(current => current?.id === record.id ? null : current);
      setNotice('Project archived. Find it under Archived projects, where you can restore or delete it.');
    });
  }

  function restoreProject(record: ModuleRecord<'projects'>) {
    void mutate(async () => {
      await api<ModuleRecord>(user, `${path}/${record.id}/action`, { action: 'restore-project' });
      setData(previous => ({ ...previous, items: previous.items.filter(item => item.id !== record.id) }));
      setSelected(current => current?.id === record.id ? null : current);
      setNotice('Project restored. It is back in Active projects.');
    });
  }

  function openRecord(record: ModuleRecord, preview = false) {
    setPreviewOnly(preview);
    setError(''); setNotice(''); setSelected(record); setForm(null);
    if (credentials) requestAnimationFrame(() => document.querySelector('.credentials-detail')?.scrollIntoView({ block: 'start' }));
    if (staff.role === 'admin' && ['projects', 'government', 'credentials'].includes(module)) {
      void mutate(async () => { setOptions(await api<ModuleOptions>(user, path + '/options')); });
    }
  }

  function canEditDocument(record: ModuleRecord) {
    if (record.localReference) return false;
    if (record.state === 'draft') return canCreateModule(module, staff.role);
    return staff.role === 'admin' && record.state === 'issued' && !record.voidedAt && !record.supersededAt;
  }

  const directAttendanceEdit = attendance && staff.role === 'admin' && form === 'edit' && selected?.state === 'submitted';

  function save(fields: Record<string, unknown>) {
    void mutate(async () => {
      const record = form === 'edit' && selected
        ? isDocumentModule(module)
          ? canReviseByEditing && selected.state === 'issued'
            ? await api<ModuleRecord>(user, `${path}/${selected.id}/revision`, {
              action: 'reissue', edit: { updatedAt: selected.updatedAt, fields },
            })
            : await api<ModuleRecord>(user, `${path}/${selected.id}/edit`, { updatedAt: selected.updatedAt, fields })
          : await api<ModuleRecord>(user, `${path}/${selected.id}/action`, { action: directAttendanceEdit ? 'edit-attendance' : attendance ? 'request-correction' : 'update', fields })
        : await api<ModuleRecord>(user, path, fields);
      setForm(null);
      upsert(record);
      if (projects || performance || credentials || (attendance && (form !== 'edit' || directAttendanceEdit))) setSelected(null);
      if (performance) setNotice(form === 'edit' ? 'Performance entry updated.' : 'Performance entry saved.');
      if (agreementRegistry) {
        setSearch('');
        setFilters(governmentOnly ? 'position=' + encodeURIComponent(governmentAgreementRole) : '');
        setNotice(jioFiberOffer ? (record.replacesId ? 'Offer letter changes saved for approval.' : 'Offer letter draft saved.') : (record.replacesId ? 'Agreement changes saved for approval.' : 'Agreement draft saved.'));
      } else if (fieldSurvey) setNotice(record.replacesId ? 'Letter changes saved for approval.' : 'Letter draft saved.');
      else if (directAttendanceEdit) setNotice('Attendance updated.');
      else setNotice(module === 'credentials' ? 'Field account created. The staff member can set their password using the sign-in page.' : 'Record saved.');
    });
  }

  function closeDocument() {
    setPreviewOnly(false);
    setSelected(null);
    if (agreementRegistry) requestAnimationFrame(() => {
      registry.current?.focus({ preventScroll: true });
      registry.current?.scrollIntoView({ block: 'start' });
    });
  }

  function downloadDocument(record: ModuleRecord, demo = false) {
    void mutate(async () => {
      const pdf = await pdfBlob(user, staff, { kind: demo ? 'module-demo' : 'module', record });
      const url = URL.createObjectURL(pdf);
      const link = document.createElement('a');
      link.href = url;
      link.download = `AH-${record.module}-${demo ? record.id : record.id.slice(0, 12)}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  function update(action: string, projectId?: string) {
    if (!selected) return;
    const id = selected.id;
    void mutate(async () => {
      let updated = await api<ModuleRecord>(user, `${path}/${id}/action`, { action, ...(projectId ? { projectId } : {}) });
      // The server reserved the issue; the official PDF is built here and uploaded to complete it.
      if (updated.state === 'issuing' && isDocumentModule(updated.module)) {
        try {
          updated = await finishIssue<ModuleRecord>(user, { kind: 'module', record: updated });
        } catch (error) {
          upsert(updated);
          throw error;
        }
      }
      upsert(updated);
      setNotice(updated.state === 'issued' ? 'Document issued.' : 'Record updated.');
    });
  }

  function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const id = selected.id;
    const employeeId = new FormData(event.currentTarget).get('employeeId');
    void mutate(async () => {
      await api(user, `${path}/${id}/assign`, { employeeId });
      setAssignmentRefresh(count => count + 1);
      setNotice('Employee assigned to this project.');
    });
  }

  async function loadMore() {
    if (!data.next) return;
    await mutate(async () => {
      const result = await api<PageResult<ModuleRecord>>(user, listPath + (searchParams ? '&' : '?') + 'cursor=' + encodeURIComponent(data.next!));
      setData(previous => {
        const known = new Set(previous.items.map(item => item.id));
        return { items: [...previous.items, ...result.items.filter(item => !known.has(item.id))], next: result.next };
      });
    });
  }

  function revise(action: RevisionAction, reason: string) {
    if (!selected) return;
    void mutate(async () => {
      const result = await api<ModuleRecord | { discarded: true }>(user, `${path}/${selected.id}/revision`, { action, reason });
      if ('discarded' in result) {
        if (documentRegister) {
          setRemovedRecords(previous => new Set([...previous, selected.id]));
          setSearchRevision(value => value + 1);
          if (selected.replacesId) setListRevision(value => value + 1);
        }
        setData(previous => ({ ...previous, items: previous.items.filter(item => item.id !== selected.id) }));
        setSelected(null);
        setNotice('Document discarded. A copy is kept in the backup.');
        return;
      }
      upsert(result);
      if (documentRegister) setSearchRevision(value => value + 1);
      setNotice(action === 'void' ? 'Document voided. The original PDF remains in the archive.' : 'Linked document opened.');
    });
  }

  function saveMilestone(fields: FormData) {
    if (!selected) return;
    void mutate(async () => {
      upsert(await api<ModuleRecord>(user, `${path}/${selected.id}/action`, { action: 'save-milestone', fields: Object.fromEntries(fields) }));
      setMilestoneRefresh(count => count + 1);
      setNotice('Milestone saved.');
    });
  }

  const activeFilters = scopedFilters;
  const text = search.trim().toLowerCase();
  const matchesText = (record: ModuleRecord) => [record.title, record.attendanceEmployee?.code, moduleStateLabels[record.state], ...config.columns.map(column => recordValue(record, column.key)),
    agreementRegistry ? (record as ModuleRecord<'agreements'>).input.particulars?.address : undefined]
    .join(' ').toLowerCase().includes(text);
  // The whole register is searched on the server; rows already on screen are also matched by status and column text.
  const base = searched?.items
    ? [...searched.items, ...data.items.filter(record => matchesText(record) && !searched.items!.some(found => found.id === record.id))]
    : data.items.filter(matchesText);
  const replaced = documentRegister
    ? new Set([...data.items, ...base].filter(record => !removedRecords.has(record.id)).map(record => record.replacesId))
    : null;
  const filtered = base.filter(record => {
    const date = 'date' in record.input ? record.input.date : '';
    const historical = isDocumentHistory(record) || Boolean(replaced?.has(record.id));
    return (!documentRegister || historical === documentHistory) && !removedRecords.has(record.id) && (!activeFilters.has('project') || record.projectId === activeFilters.get('project'))
      && (!activeFilters.has('from') || date >= activeFilters.get('from')!)
      && (!activeFilters.has('to') || date <= activeFilters.get('to')!)
      && (!activeFilters.has('position') || (record as ModuleRecord<'agreements'>).input.position === activeFilters.get('position'))
      && (!attendance || ((!activeFilters.has('attendance') || (record as ModuleRecord<'attendance'>).input.attendance === activeFilters.get('attendance'))
        && (!activeFilters.has('workLocation') || (record as ModuleRecord<'attendance'>).input.workLocation === activeFilters.get('workLocation'))
        && (attendanceView !== 'review' || !record.attendanceClockOpen)))
      && (!selectedStates || selectedStates.split(',').includes(record.state));
  });

  function changeAttendanceFilter(key: string, value: string) {
    const next = new URLSearchParams(filters);
    if (value) next.set(key, value);
    else next.delete(key);
    setFilters(next.toString());
  }

  if (!allowed) return <p className="error" role="status">Your role cannot access this register.</p>;

  return <>
    <div className={projects ? "module-intro project-intro" : governmentOnly ? "module-intro employee-intro agreement-intro government-agreement-intro" : fieldSurvey ? "module-intro employee-intro agreement-intro survey-intro" : credentials ? "module-intro employee-intro agreement-intro credentials-intro" : performance ? "module-intro employee-intro agreement-intro performance-intro" : attendance ? "module-intro employee-intro agreement-intro attendance-intro" : agreementRegistry || certificateRegister ? "module-intro employee-intro agreement-intro" : "module-intro"}><div>{agreementRegistry && <h1>{governmentOnly ? 'Government Projects Agreements' : pageTitle}</h1>}{fieldSurvey && <h1>{config.title}</h1>}{experience && <h1>Experience &amp; Relieving Letters</h1>}{credentials && <h1>Team Leader (TL) &amp; ASM Dashboard Credentials</h1>}{attendance && <h1 className="attendance-heading"><CalendarCheck size={21} aria-hidden="true"/> Daily Attendance</h1>}{performance && <h1>Performance Tracking &amp; Targets</h1>}{payslips && <h1>Payroll &amp; Monthly Payslips</h1>}{projects && <h1 className="project-heading">Company Projects &amp; Campaigns</h1>}<p>{governmentOnly ? 'Executive agreements with fixed 35% net profit share and no probation.' : jioFiberOffer ? 'Prepare and issue work-from-home offers for JioFiber telecalling.' : performance ? 'Monitor monthly target achievement against the 80% threshold by employee, project, and reporting manager.' : config.description}</p></div><div className="actions">
      {governmentOnly && <span className="status">{data.items.length}{data.next ? ' +' : ''} saved</span>}
      {governmentOnly && <a className="button" href="#government?records=1">Project records &amp; milestones</a>}
      {agreementRegistry && !jioFiberOffer && staff.role === 'admin' && !templateEditingHeld && <a className="button" href="#templates?doc=agreement"><FilePenLine size={17}/> Edit template wording</a>}
      {!monthlyAttendance && <ReportButton user={user} report={jioFiberOffer ? 'jiofiber-offer' : governmentOnly ? 'government-agreements' : module}/>}
      {!documentHistory && !governmentOnly && !certificateRegister && !performance && !attendance && !credentials && canCreateModule(module, staff.role) && <button className="button primary" disabled={busy} onClick={() => startForm('create')}><Plus size={17}/>{createLabel}</button>}
      {attendance && !monthlyAttendance && canCreateModule(module, staff.role) && <button className="button primary" disabled={busy} onClick={() => startForm('create')}><Plus size={16}/> Record an exception</button>}
    </div></div>
    {attendance && <nav className="admin-attendance-views" aria-label="Attendance views">
      {(['today', 'review', 'all', ...(staff.role === 'admin' ? ['monthly'] as const : [])] as const).map(view => <button className="button" type="button" key={view}
        aria-pressed={attendanceView === view} onClick={() => {
          setAttendanceView(view);
          setAttendanceReview('');
          setFilters('');
          setSearch('');
          setSelected(null);
          setForm(null);
        }}>{view === 'today' ? 'Today' : view === 'review' ? 'Needs review' : view === 'monthly' ? 'Monthly report' : 'All records'}</button>)}
    </nav>}
    {attendance && attendanceView === 'today' && staff.role === 'admin' && <AdminAttendanceToday user={user} revision={searchRevision}/>}
    {monthlyAttendance ? <AdminAttendanceMonthly user={user} revision={searchRevision}/> : <>
    {module === 'payslips' && <PayrollRun user={user} admin={staff.role === 'admin'} refresh={data}/>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="module-notice" role="status">{notice}</p>}
    {projects && staff.role === 'admin' && <nav className="project-views" aria-label="Project list">
      <a href="#projects" aria-current={queue === 'inactive' ? undefined : 'page'}>Active projects</a>
      <a href="#projects?states=inactive" aria-current={queue === 'inactive' ? 'page' : undefined}><Archive size={15} aria-hidden="true"/> Archived projects</a>
    </nav>}
    {projects && queue === 'inactive' && <p className="project-archive-note">Archived projects are hidden from the Projects list. Nothing is lost: their employees, assignments and records are kept. <strong>Restore</strong> puts a project back in Active projects. <strong>Delete</strong> removes it from the database for good, and only works once no employee or field account is assigned to it.</p>}
    {(!documentHistory && (form || showExperienceForm || (governmentOnly && canCreateModule(module, staff.role)))) && (projects ? <ProjectForm key={form + (selected?.id ?? '')}
      existing={(form === 'edit' ? selected : null) as ModuleRecord<'projects'> | null}
      codes={options.projects.map(project => project.code)} busy={busy || loading} onSave={save}
      onCancel={() => { setForm(null); setSelected(null); }}/> : <ModuleForm jioFiberOffer={jioFiberOffer} attendanceClock={attendance ? attendanceClock : undefined} directAttendanceEdit={directAttendanceEdit} loadBenchmark={performance ? loadBenchmark : undefined} governmentOnly={governmentOnly} key={form + (selected?.id ?? '')} module={module} existing={form === 'edit' ? selected ?? undefined : undefined}
      createDesignation={module === 'agreements' ? input => api<DesignationTemplate>(user, path + '/designation-templates', input) : undefined}
      loadAgreementReference={module === 'agreements' ? loadAgreementReference : undefined}
      checkAgreementReference={module === 'agreements' ? checkSurveyReference : undefined}
      loadAgreementEmployeeCode={module === 'agreements' ? loadAgreementEmployeeCode : undefined}
      checkAgreementEmployeeCode={module === 'agreements' ? checkAgreementEmployeeCode : undefined}
      loadSurveyReference={fieldSurvey ? loadSurveyReference : undefined}
      checkSurveyReference={fieldSurvey ? checkSurveyReference : undefined}
      checkSurveyEmployeeCode={fieldSurvey ? checkSurveyEmployeeCode : undefined}
      loadEmployee={module === 'agreements' || fieldSurvey ? id => api<AgreementEmployee>(user, path + '/options/' + encodeURIComponent(id)) : undefined}
      options={options} busy={busy} onSave={save} onCancel={() => setForm(null)}/>)}

    {selected && !form && (isDocumentModule(module)
      ? <ModuleDocument key={selected.id + (selected.voidedAt ?? '')} user={user} staff={staff} record={selected} demo={viewingSample} previewOnly={previewOnly} busy={busy} error={error}
          onUpdate={viewingSample ? undefined : update} onRevision={viewingSample ? undefined : revise}
          onEdit={(!viewingSample && !documentHistory && (canReviseByEditing ? canEditDocument(selected) : selected.state === 'draft' && canCreateModule(module, staff.role))) ? () => startForm('edit', selected) : undefined} onClose={closeDocument}/>
      : <section className={credentials ? 'panel credentials-detail' : 'panel'}>
        <header className="panel-title"><div><h2>{selected.title}</h2><p>{moduleStateLabels[selected.state]}</p></div>
          <button className="icon-button" aria-label="Close record" onClick={() => setSelected(null)}><X size={18}/></button>
        </header>
        <dl className="details">
          {config.fields.filter(field => field.key !== 'title').map(field => <div key={field.key}><dt>{field.label}</dt><dd>{recordValue(selected, field.key)}</dd></div>)}
        </dl>
        {(['projects', 'government'].includes(module) && ['admin', 'hr'].includes(staff.role)) &&
          <ProjectHistory key={selected.id} user={user} path={path} projectId={selected.id} refresh={assignmentRefresh}/>}
        {module === 'government' && <Milestones key={selected.id + ':' + milestoneRefresh} items={selected.milestones ?? []} busy={busy}
          onSave={staff.role === 'admin' ? saveMilestone : undefined}/>}
        {module === 'credentials' && selected.territory && <p className="detail-alert">Assigned territory <strong>{selected.territory}</strong></p>}
        {selected.correction && <p className="detail-alert">Requested attendance: <strong>{selected.correction.input.attendance}{selected.correction.input.checkIn ? ' at ' + selected.correction.input.checkIn : ''}{selected.correction.input.checkOut ? ' → ' + (selected.correction.input.checkOutDate ? selected.correction.input.checkOutDate + ' ' : '') + selected.correction.input.checkOut : ''}{selected.correction.input.unpaidBreakMinutes ? ' · ' + selected.correction.input.unpaidBreakMinutes + ' min unpaid break' : ''}</strong> · {selected.correction.input.notes}</p>}
        {(['projects', 'government'].includes(module) && staff.role === 'admin') && <form onSubmit={assign} className="record-actions">
          <button type="button" className="button" disabled={busy} onClick={() => startForm('edit', selected)}>Edit project</button>
          <div className="portal-select-field"><span>Assign employee</span><PortalSelect label="Assign employee" name="employeeId" required defaultValue=""><option value="">Choose employee</option>{options.employees.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}</PortalSelect></div>
          <button className="button primary" disabled={busy || !options.employees.length}>Assign to project</button>
        </form>}
        {module === 'credentials' && staff.role === 'admin' && <form className="record-actions" onSubmit={event => {
          event.preventDefault(); update('reassign', String(new FormData(event.currentTarget).get('projectId')));
        }}>
          <button className={selected.state === 'active' ? 'button credentials-deactivate' : 'button'} type="button" disabled={busy} onClick={() => update(selected.state === 'active' ? 'deactivate' : 'restore')}>
            {selected.state === 'active' ? 'Deactivate portal access' : 'Restore portal access'}
          </button>
          <div className="portal-select-field"><span>Assigned project</span><PortalSelect label="Assigned project" required name="projectId" key={selected.projectId} defaultValue={selected.projectId}>
            <option value="">Select project</option>{options.projects.map(item => <option value={item.id} key={item.id}>{item.label}{item.territory ? ' · ' + item.territory : ''}</option>)}
          </PortalSelect></div>
          <button className="button primary" disabled={busy || !options.projects.length}>Save assignment</button>
        </form>}
        {['attendance', 'performance', 'reports'].includes(module) && <div className="record-actions">
          {module === 'attendance' && !selected.attendanceClockOpen && selected.state !== 'correction' && canCreateModule(module, staff.role) &&
            <button className="button" disabled={busy} onClick={() => startForm('edit', selected)}>Request correction</button>}
          {staff.role === 'admin' && !selected.localReference && !selected.attendanceClockOpen && ['submitted', 'correction'].includes(selected.state) &&
            <button className="button primary" disabled={busy} onClick={() => update('accept')}>{selected.state === 'correction' ? 'Approve correction' : 'Approve record'}</button>}
          {staff.role === 'admin' && selected.state === 'correction' &&
            <button className="button" disabled={busy} onClick={() => update('reject-correction')}>Reject correction</button>}
        </div>}
        {staff.role === 'admin' && <div className="record-actions">
          <button type="button" className="button delete-action" disabled={busy} onClick={() => askDelete(selected)}><Trash2 size={16}/> Delete</button>
        </div>}
      </section>)}

    {projects ? (loading ? <SkeletonTable columns={3}/> : <section aria-label="Project cards">
      <ProjectCards records={filtered as ModuleRecord<'projects'>[]} employees={options.employees} archived={queue === 'inactive'}
        onOpen={openRecord} onEdit={canCreateModule(module, staff.role) ? record => startForm('edit', record) : undefined}
        onArchive={staff.role === 'admin' ? archiveProject : undefined} onRestore={staff.role === 'admin' ? restoreProject : undefined}
        onDelete={staff.role === 'admin' ? askDelete : undefined} busy={busy}/>
      {!filtered.length && (queue === 'inactive'
        ? <Empty icon={Archive} title="No archived projects" hint="Use the archive icon on a project card to move it here. You can restore it or delete it permanently from this page."/>
        : <Empty icon={FileText} title="No projects yet" hint="Projects appear here once they are added."/>)}
      {data.next && <button className="button more" disabled={busy} onClick={() => void loadMore()}>Load more</button>}
    </section>) : <section className={fieldSurvey ? 'panel agreement-registry field-survey-registry' : governmentOnly ? 'panel agreement-registry government-agreement-registry' : agreementRegistry ? 'panel agreement-registry' : attendance ? 'panel experience-registry attendance-log' : credentials ? 'panel experience-registry credentials-log' : payslips ? 'panel experience-registry payslip-registry' : performance ? 'panel experience-registry performance-log' : certificateRegister || credentials ? 'panel experience-registry' : 'panel'} ref={registry} tabIndex={agreementRegistry ? -1 : undefined}
      aria-labelledby="module-register-heading">
      <header className="panel-title"><div>
        <h2 id="module-register-heading">{agreementRegistry ? (governmentOnly ? 'Government Projects Agreements Registry' : jioFiberOffer ? 'JioFiber offer letter register' : 'Saved Agreements Registry') : experience ? 'Issued Experience Certificates' : payslips ? 'Payslip register' : credentials ? 'Provisioned TL & ASM Accounts' : performance ? 'Performance Benchmarks' : attendance ? 'Attendance Log (' + filtered.length + (data.next ? '+' : '') + ')' : config.title + ' register'}</h2>
        {agreementRegistry && !jioFiberOffer && <p>{documentHistory ? 'Earlier versions and voided agreements' : governmentOnly ? 'Drafts and issued government agreements' : 'Drafts and issued agreements'}</p>}
      </div><div className={compactDocumentRegistry ? "agreement-filters" : credentials ? "credentials-filters" : "actions"}>
        <label className="search"><Search size={17}/><input value={search} onChange={event => setSearch(event.target.value)}
          aria-label={'Search ' + config.title.toLowerCase()} placeholder={fieldSurvey ? (telecaller ? 'Name, reference or role' : 'Name, reference or area') : attendance ? 'Search employee name or ID' : agreementRegistry ? 'Search name, ID or address' : credentials ? 'Search name or email' : 'Search name, code or title'}/></label>
        {credentials && <PortalSelect label="Filter accounts by status" value={accountStatus}
          onChange={value => setAccountStatus(value)}>
          <option value="active">Active</option><option value="inactive">Inactive</option><option value="">All statuses</option>
        </PortalSelect>}
        {agreementRegistry && !governmentOnly && !jioFiberOffer && <PortalSelect label="Filter agreements by role" value={activeFilters.get('position') ?? ''} disabled={busy}
          onChange={value => setFilters(value ? 'position=' + encodeURIComponent(value) : '')}>
          <option value="">All Roles</option>{agreementRoles.filter(role => role !== jioFiberRetainerRole).map(role => <option key={role}>{role}</option>)}
        </PortalSelect>}
      </div></header>
      {attendance && <div className="admin-attendance-filters">
        {attendanceView !== 'today' && <><label>From<input type="date" value={activeFilters.get('from') ?? ''} max={activeFilters.get('to') ?? undefined}
          onChange={event => changeAttendanceFilter('from', event.target.value)}/></label>
        <label>To<input type="date" value={activeFilters.get('to') ?? ''} min={activeFilters.get('from') ?? undefined}
          onChange={event => changeAttendanceFilter('to', event.target.value)}/></label></>}
        <div className="portal-select-field"><span>Project</span><PortalSelect label="Project" openDownward value={activeFilters.get('project') ?? ''} onChange={value => changeAttendanceFilter('project', value)}>
          <option value="">All projects</option>{options.projects.map(project => <option key={project.id} value={project.id}>{project.label}</option>)}
        </PortalSelect></div>
        <div className="portal-select-field"><span>Attendance status</span><PortalSelect label="Attendance status" value={activeFilters.get('attendance') ?? ''} onChange={value => changeAttendanceFilter('attendance', value)}>
          <option value="">All statuses</option>{attendanceStatuses.map(status => <option key={status}>{status}</option>)}
        </PortalSelect></div>
        <div className="portal-select-field"><span>Review status</span><PortalSelect label="Review status" value={attendanceReview} onChange={value => setAttendanceReview(value)}>
          <option value="">{attendanceView === 'review' ? 'All needing review' : 'All review statuses'}</option>
          <option value="submitted">Pending review</option><option value="correction">Correction requested</option>
          {attendanceView !== 'review' && <option value="accepted">Approved</option>}
        </PortalSelect></div>
        <div className="portal-select-field"><span>Work location</span><PortalSelect label="Work location" value={activeFilters.get('workLocation') ?? ''} onChange={value => changeAttendanceFilter('workLocation', value)}>
          <option value="">All locations</option>{attendanceWorkLocations.map(location => <option key={location}>{location}</option>)}
        </PortalSelect></div>
        {(filters || search || attendanceReview) && <button className="button" onClick={() => { setFilters(''); setSearch(''); setAttendanceReview(''); }}>Clear filters</button>}
      </div>}
      {documentRegister && <div className="offer-register-toolbar">
        <nav className="offer-register-views" aria-label={agreementRegistry ? 'Agreement register views' : 'Document register views'}>
          <a href={documentPath} aria-current={!documentHistory && !queue ? 'page' : undefined}><FileText size={16} aria-hidden="true"/> {agreementRegistry && !jioFiberOffer ? 'Current agreements' : 'Current documents'}</a>
          <a href={historyPath} aria-current={documentHistory ? 'page' : undefined}><History size={16} aria-hidden="true"/> {agreementRegistry && !jioFiberOffer ? 'Agreement history' : 'Document history'}</a>
        </nav>
      </div>}
      {queue && !projects && !attendance && <div className="record-actions"><span>Showing records awaiting action</span><a className="text-link" href={documentPath}>View all records</a></div>}
      {filterable && !attendance && <form key={filters} className="record-actions" onSubmit={event => {
        event.preventDefault();
        const params = new URLSearchParams();
        for (const [key, value] of new FormData(event.currentTarget)) if (value) params.set(key, String(value));
        setFilters(params.toString());
      }}>
        <div className="portal-select-field"><span>Filter by project</span><PortalSelect label="Filter by project" name="project" defaultValue={new URLSearchParams(filters).get('project') ?? ''}>
          <option value="">All accessible projects</option>{options.projects.map(project => <option key={project.id} value={project.id}>{project.label}</option>)}
        </PortalSelect></div>
        <label>From date<input name="from" type="date" defaultValue={new URLSearchParams(filters).get('from') ?? ''}/></label>
        <label>To date<input name="to" type="date" defaultValue={new URLSearchParams(filters).get('to') ?? ''}/></label>
        <button className="button" disabled={loading}>Apply filters</button>
        {filters && <button type="button" className="button" onClick={() => setFilters('')}>Clear filters</button>}
      </form>}
      {loading ? <SkeletonTable columns={compactDocumentRegistry ? 6 : certificateRegister ? (payslips ? 6 : 5) : config.columns.length + 3}/> : <>
        {compactDocumentRegistry && filtered.length > 0 && <div className="table-wrap stack"><table>
          <thead><tr>{(fieldSurvey
            ? ['Employee & reference', telecaller ? 'Role & start date' : 'Role & area', telecaller ? 'Fixed monthly salary' : 'Salary / Stipend', 'Dates', 'Status', 'Actions']
            : ['Employee & address', 'Project & role', 'Salary & share', 'Dates', 'Status', 'Actions'])
            .map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{filtered.map(item => {
            if (fieldSurvey) return <FieldSurveyRegistryRow key={item.id} record={item as ModuleRecord<'field-survey' | 'political-survey-telecaller'>} telecaller={telecaller} busy={busy}
              onView={() => openRecord(item)} onPreview={() => openRecord(item, true)}
              onEdit={!documentHistory && canEditDocument(item) ? () => startForm('edit', item) : undefined}
              onDownload={item.state === 'issued' ? () => downloadDocument(item) : undefined}
              onDelete={staff.role === 'admin' && !item.localReference ? () => askDelete(item) : undefined}/>;
            const record = item as ModuleRecord<'agreements'>;
            const demo = Boolean(record.localReference);
            return <AgreementRegistryRow key={record.id} record={record} demo={demo} busy={busy}
              onView={() => openRecord(record)} onPreview={() => openRecord(record, true)} onDownload={() => downloadDocument(record, demo)}
              onDiscard={!demo && staff.role === 'admin' && !documentHistory && record.state === 'draft'
                ? () => del.ask({ type: 'agreements', id: record.id, name: record.title, discardDraft: true }) : undefined}
              onDelete={!demo && staff.role === 'admin' && documentHistory && record.voidedAt ? () => askDelete(record) : undefined}
              onEdit={!documentHistory && canEditDocument(record) ? () => startForm('edit', record) : undefined}/>;
          })}</tbody>
        </table></div>}
        {certificateRegister && filtered.length > 0 && <div className="table-wrap stack"><table className={`experience-register payroll-document-register${payslips ? ' payslip-register' : ''}`}>
          <thead><tr>{['Employee', experience ? 'Tenure' : 'Pay period', ...(payslips ? ['Model'] : []), experience ? 'Issued' : 'Net pay', 'Status', 'Actions'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{filtered.map(item => {
            const record = item as ModuleRecord<'experience'> | ModuleRecord<'payslips'>;
            const dateLabel = (date?: string) => date ? new Date(date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—';
            return <tr key={record.id}>
              <td data-label="Employee"><strong>{record.title}</strong><small>{[record.employee?.code, record.employee?.title].filter(Boolean).join(' · ')}</small></td>
              {record.module === 'experience' ? <>
                <td data-label="Tenure">{dateLabel(record.employee?.joiningDate)} → {dateLabel(record.input.endDate)}</td>
                <td data-label="Issued"><span>{dateLabel(record.localReference ? record.input.date : record.issuedAt)}</span><span className={`experience-inline-status status ${record.state}`}>{record.localReference ? 'Sample' : record.state === 'issued' ? documentStatus(record) : moduleStateLabels[record.state]}</span></td>
              </> : <>
                <td data-label="Pay period">{new Date(record.input.period + '-01T00:00:00Z').toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })}</td>
                <td data-label="Model">{record.employee?.compensation.model === 'target' ? `Target-Based (${record.input.achieved / 100}%)` : 'On-Roll'}</td>
                <td data-label="Net pay">{record.payroll ? '₹' + formatMoney(record.payroll.net) : '—'}</td>
              </>}
              <td data-label="Status" className={experience ? "experience-desktop-status" : undefined}><span className={`status ${record.state}`}>{record.localReference ? 'Sample' : record.state === 'issued' ? documentStatus(record) : moduleStateLabels[record.state]}</span></td>
              <td data-label="Actions"><div className="experience-row-actions">
                <button className="button" onClick={() => openRecord(record)}>View</button>
                <PdfPreviewButton documentName={record.title} onClick={() => openRecord(record, true)} disabled={busy}/>
                {staff.role === 'admin' && <button type="button" className="icon-button delete-action" title="Delete" aria-label={'Delete ' + (experience ? 'experience letter' : 'payslip') + ' for ' + record.title} disabled={busy} onClick={() => askDelete(record)}><Trash2 size={16}/></button>}
                <button className="button experience-download" aria-label={'Download ' + (payslips ? 'payslip' : 'letter') + ' for ' + record.title} disabled={busy} onClick={() => downloadDocument(record, record.localReference)}><Download size={16}/></button>
              </div></td>
            </tr>;
          })}</tbody>
        </table></div>}
        {performance && filtered.length > 0 && <div className="table-wrap stack"><table className="experience-register performance-register">
          <thead><tr>{['Period', 'Employee', 'Project & manager', 'Achievement', 'Actions'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{filtered.map(item => {
            const record = item as ModuleRecord<'performance'>;
            const ratio = performanceAchievement(record.input.target, record.input.completed);
            const employee = options.employees.find(item => item.id === record.input.employeeId);
            return <tr key={record.id}>
              <td data-label="Period">{record.input.period}{record.localReference && <small>Sample</small>}</td>
              <td data-label="Employee"><strong>{record.title}</strong><small>{record.employee?.code ?? employee?.label.split(' · ').at(-1)}</small></td>
              <td data-label="Project & manager">{record.projectTitle ?? record.employee?.project}<small>{(record.employee?.manager ?? employee?.manager) && `Mgr: ${record.employee?.manager ?? employee?.manager}`}</small></td>
              <td data-label="Achievement"><strong>{performancePercentage(ratio)}</strong> ({record.input.completed}/{record.input.target})<small>{performanceThreshold(ratio)}</small></td>
              <td data-label="Actions"><div className="performance-actions">
                <button className="button" onClick={() => openRecord(record)}>View</button>
                {canCreateModule(module, staff.role) && <button className="icon-button" title="Edit performance entry" aria-label={'Edit performance for ' + record.title} onClick={() => startForm('edit', record)} disabled={busy}><Pencil size={15}/></button>}
                {staff.role === 'admin' && <button type="button" className="icon-button performance-remove" title="Remove performance entry"
                  aria-label={'Remove performance for ' + record.title} onClick={() => removePerformance(record)} disabled={busy}><Trash2 size={15}/></button>}
              </div></td>
            </tr>;
          })}</tbody>
        </table></div>}
        {attendance && filtered.length > 0 && <div className="table-wrap stack"><table className="experience-register attendance-register">
          <thead><tr>{['Date', 'Employee', 'Project & Manager', 'Work location', 'Hours Worked', 'Status', 'Actions'].map(label =>
            <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{filtered.map(item => {
            const record = item as ModuleRecord<'attendance'>;
            const employee = options.employees.find(choice => choice.id === record.input.employeeId);
            const date = formatAttendanceDate(record.input.date);
            const hours = formatWorkedHours(record.input);
            return <tr key={record.id} data-record-id={record.id}>
              <td className="attendance-cell-date" data-label="Date">{date}{record.input.checkIn && <small>{formatEmployeeTime(record.input.checkIn)}{record.input.checkOut && ' – ' + formatEmployeeTime(record.input.checkOut)}</small>}
                {record.input.checkOutDate && record.input.checkOutDate !== record.input.date && <small>Out {formatAttendanceDate(record.input.checkOutDate)}</small>}
                </td>
              <td className="attendance-cell-employee" data-label="Employee"><strong>{record.title}</strong><small>{record.attendanceEmployee?.code ?? employee?.label.split(' · ').at(-1)}</small></td>
              <td className="attendance-cell-project" data-label="Project & Manager">{record.projectTitle ?? '—'}
                {(record.attendanceEmployee?.manager || employee?.manager) && <small>Mgr: {record.attendanceEmployee?.manager || employee?.manager}</small>}</td>
              <td className={'attendance-cell-location' + (record.input.workLocation ? '' : ' attendance-location-unset')} data-label="Work location">{record.input.workLocation ?? '—'}</td>
              <td className={'attendance-cell-hours' + (hours === '—' ? ' attendance-hours-unset' : '')} data-label="Hours Worked"><div>{hours}
                {Boolean(record.input.unpaidBreakMinutes) && <small>{record.input.unpaidBreakMinutes} min unpaid break</small>}</div></td>
              <td className="attendance-cell-status" data-label="Status"><strong className="attendance-row-status" data-status={record.input.attendance}>{record.input.attendance}</strong><small>{record.attendanceClockOpen ? 'Checked in' : moduleStateLabels[record.state]}</small></td>
              <td className="attendance-cell-actions" data-label="Actions"><div className="performance-actions attendance-actions">
                <button className="button" onClick={() => openRecord(record)}>View</button>
                {canCreateModule(module, staff.role) && !record.attendanceClockOpen && ['submitted', 'accepted'].includes(record.state) &&
                  <button className="icon-button" aria-label={'Edit attendance for ' + record.title} title="Edit attendance"
                    disabled={busy} onClick={() => startForm('edit', record)}><Pencil size={15}/></button>}
                {staff.role === 'admin' && <button className="icon-button delete-action performance-remove"
                  aria-label={'Delete attendance for ' + record.title} title="Delete attendance" disabled={busy}
                  onClick={() => askDelete(record)}><Trash2 size={16}/></button>}
              </div></td>
            </tr>;
          })}</tbody>
        </table></div>}
        {credentials && filtered.length > 0 && <div className="table-wrap stack"><table className="experience-register credentials-register">
          <thead><tr>{['Leader Name', 'Role & Project', 'Login Email', 'Status', 'Actions'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{filtered.map(item => {
            const record = item as ModuleRecord<'credentials'>;
            return <tr key={record.id}>
              <td data-label="Leader Name"><strong>{record.title}</strong></td>
              <td data-label="Role & Project"><strong>{record.input.position}</strong><small>{record.projectTitle}</small></td>
              <td data-label="Login Email">{record.input.email}</td>
              <td data-label="Status">{statusBadge(record.state)}</td>
              <td data-label="Actions"><div className="performance-actions"><button className="button credentials-manage" onClick={() => openRecord(record)}>Manage</button>
                {staff.role === 'admin' && <button type="button" className="icon-button delete-action" title="Delete account" aria-label={'Delete account for ' + record.title} disabled={busy} onClick={() => askDelete(record)}><Trash2 size={16}/></button>}</div></td>
            </tr>;
          })}</tbody>
        </table></div>}
        {!compactDocumentRegistry && !certificateRegister && !performance && !attendance && !credentials && filtered.length > 0 && <div className="table-wrap stack"><table>
          <thead><tr><th scope="col">Record</th>{config.columns.map(column => <th scope="col" key={column.key}>{column.label}</th>)}<th scope="col">Status</th><th scope="col">Action</th></tr></thead>
          <tbody>{filtered.map(record => <tr key={record.id} data-record-id={record.id}>
            <td data-label="Record"><strong>{record.title}</strong></td>
            {config.columns.map(column => <td key={column.key} data-label={column.label}>{recordValue(record, column.key)}</td>)}
            <td data-label="Status">{record.state === 'issued' ? <span className="status">{documentStatus(record)} · v{record.version ?? 1}</span> : statusBadge(record.state)}</td>
            <td data-label="Action"><div className="performance-actions"><button className="table-link" onClick={() => openRecord(record)}>Open record <ArrowUpRight size={14}/></button>
              {staff.role === 'admin' && <button type="button" className="icon-button delete-action" title="Delete" aria-label={'Delete ' + record.title} disabled={busy} onClick={() => askDelete(record)}><Trash2 size={16}/></button>}</div></td>
          </tr>)}</tbody>
        </table></div>}
        {!filtered.length && (search.trim()
          ? <Empty icon={Search} title={`No records match “${search.trim()}”`} hint="Check the spelling, or search by name or code."><button className="button" onClick={() => setSearch('')}>Clear search</button></Empty>
          : filters && !governmentOnly ? <Empty icon={Search} title="No records for these filters" hint={agreementRegistry ? 'Choose another role or show all roles.' : attendance ? 'Try different filters or check All records.' : 'Try a wider date range or another project.'}><button className="button" onClick={() => setFilters('')}>Clear filters</button></Empty>
            : queue ? <Empty icon={CircleCheck} title="Nothing is waiting here" hint="Everything in this queue has been dealt with."/>
              : documentRegister && documentHistory ? <Empty icon={History} title={agreementRegistry ? "No previous agreements" : "No previous documents"} hint="Earlier versions and voided documents appear here."/>
              : <Empty icon={FileText} title={credentials ? (accountStatus ? 'No ' + accountStatus + ' accounts' : 'No accounts yet') : `No ${pageTitle.toLowerCase()} yet`} hint={showExperienceForm ? (credentials ? 'Use the form above to provision an account.' : 'Use the form above to prepare a document.') : canCreateModule(module, staff.role) ? attendance ? 'Use Record an exception to add a manual entry.' : `Use “${createLabel}” to prepare the first record.` : 'Records will appear here once they are added.'}/>)}
        {searched?.more && <p className="empty">Showing the first matches. Type more to narrow them.</p>}
        {data.next && <button className="button more" disabled={busy} onClick={() => void loadMore()}>Load more</button>}
      </>}
    </section>}
    {del.dialog}
    </>}
  </>;
}

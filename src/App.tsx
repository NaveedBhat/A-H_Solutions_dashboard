import { useConfirmSignOut } from './ConfirmSignOut';
import { PortalSelect } from './PortalSelect';
import { AdminProfileCorrections } from './ProfileCorrections';
import { AdminLeavePage } from './AdminLeavePage';
import { ChangePassword } from './ChangePassword';
import { EmployeePortalSettings } from './EmployeePortalSettings';
import { EmployeeAccess } from './EmployeeAccess';
import type { ModuleOptions } from './ModuleForm';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { FirebaseError } from 'firebase/app';
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { ArrowUpRight, BriefcaseBusiness, CalendarCheck, ChartNoAxesCombined, ClipboardList, Eye, EyeOff, FileBadge2, FilePenLine, History, FileSignature, FileText, LayoutDashboard, Landmark, LogOut, Menu, Pencil, Plus, RadioTower, Receipt, UserPlus, Search, Settings, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import { type DirectoryEmployee, type Employee, type Offer, type OfferAction, type Staff, compensationSummary, engagementPayLabels, offerEngagementUnit, documentStatus, isDocumentHistory, formatMoney, documentPrimaryAction } from '../shared/domain';
import { api, auth, usesLocalAuth, type PageResult } from './client';
import { finishIssue, pdfBlob } from './pdfClient';
import { EmployeeForm } from './EmployeeForm';
import { PdfPreviewButton } from './PdfPreviewButton';
import { EmployeeHistory } from './EmployeeHistory';
import { EmployeeDocumentChooser, employeeDocumentEntries, EmployeeIssuedDocuments, type EmployeeDocumentArchive } from './EmployeeIssuedDocuments';
import { DocumentRevision, type RevisionAction } from './DocumentRevision';
import { DocumentPdfPreview, type PdfPreviewSource } from './ScrollablePdfPreview';
import { PortalLoading } from './LoadingIndicator';
import { OfficialLetterhead } from './OfficialLetterhead';
import { FieldReports } from './FieldReports';
import { ModuleDocument, ModuleRegister } from './ModuleRegister';
import { canReadModule, isModule, type ModuleRecord } from '../shared/modules';
import { ComingSoon } from './ComingSoon';
import { UpdateNotice } from './UpdateNotice';
import { isModuleLoadError, refreshPortal } from './bundle';
import { comingSoon } from '../shared/release';
import { EmployeeTools } from './EmployeeTools';
import { useSearch } from './useSearch';
import { AuditLog } from './AuditLog';
import { TemplateEditor, unsavedWording } from './TemplateEditor';
import { Overview } from './Overview';
import { useDelete } from './DeleteRecord';
import { ReportButton } from './ReportButton';
import { Empty, SkeletonTable } from './ui';
import { canViewLeaveRequests, isTlRegister, roleNames, staffPortalRoleError, staffPortalTabs, type StaffPortalRole } from '../shared/staffAccess';
import { LoginRoles, type LoginRole } from './LoginRoles';
import { offerLetterTab, offerLetterTabs } from './offerLetterNavigation';

const DeployedEmployees = lazy(() => import('./DeployedEmployees'));
const StaffAccess = lazy(() => import('./StaffAccess'));

const groups = [
  { name: 'Workspace', links: [['overview', 'Overview', LayoutDashboard], ['employees', 'Employees', Users], ['projects', 'Projects', BriefcaseBusiness]] },
  { name: 'Documents & Pay', links: [['offers', 'Offer letters', FileText], ['agreements', 'Agreements', FileSignature], ['payslips', 'Payslips', Receipt], ['experience', 'Experience letters', FileBadge2], ['letterhead', 'Official Letterhead', FileText]] },
  { name: 'Operations', links: [['government', 'Government projects', Landmark], ['deployed-employees', 'Deployed employees', Users], ['attendance', 'Daily attendance', CalendarCheck], ['performance', 'Performance tracking', ChartNoAxesCombined], ['reports', 'Jio Fiber Reports', ClipboardList]] },
  { name: 'Administration', links: [['leave-requests', 'Leave requests', CalendarCheck], ['profile-corrections', 'Profile corrections', FilePenLine], ['settings', 'Settings', Settings], ['staff-access', 'Staff access', ShieldCheck], ['templates', 'Document wording', FilePenLine], ['audit', 'Activity log', History]] },
] as const;
const allLinks = groups.flatMap(group => [...group.links]);
const offerTabIcons = {
  offers: FileText,
  'jiofiber-offer': RadioTower,
  'field-survey': ClipboardList,
  'political-survey-telecaller': Landmark,
};
const ready = new Set(['overview', 'employees', 'offers']);
const offerStatus: Record<Offer['state'], string> = {
  draft: 'Draft', review: 'In review', approved: 'Approved', issuing: 'Issuance pending', issued: 'Issued',
};
const displayDate = (date: string) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(date));

function Brand({ onSignIn = false }: { onSignIn?: boolean }) {
  return <div className="brand"><img src={onSignIn ? "/brand/sign-in-logo.webp" : "/brand/logo-mark.webp"} alt="" width="34" height="34"/><span>A&amp;H Solutions</span></div>;
}

function Login({ user, message, messageIsError, selectedRole, onRoleSelect, onAttempt, onSignOut }: {
  user: User | null; message: string; messageIsError: boolean; selectedRole: LoginRole; onRoleSelect: (role: LoginRole) => void; onAttempt: (role: LoginRole) => void; onSignOut: () => void;
}) {
  const [error, setError] = useState('');
  const [resetting, setResetting] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth) return;
    const fields = new FormData(event.currentTarget);
    setPasswordVisible(false);
    setError(''); setNotice('');
    setBusy(true);
    try {
      const email = String(fields.get('email')).trim();
      if (resetting) {
        await sendPasswordResetEmail(auth, email);
        setNotice('If this email has an account, you will receive a password setup link.');
      } else {
        onAttempt(selectedRole);
        await signInWithEmailAndPassword(auth, email, String(fields.get('password')));
      }
    } catch (failure) {
      if (failure instanceof FirebaseError && failure.code === 'auth/network-request-failed') {
        setError(usesLocalAuth
          ? 'Could not reach the local sign-in emulator. Make sure it is running and try again.'
          : 'Could not reach the sign-in service. Check your connection and try again.');
      } else if (resetting) setNotice('If this email has an account, you will receive a password setup link.');
      else setError(usesLocalAuth
        ? 'Sign-in failed. Check your local demo email and password.'
        : 'Sign-in failed. Check your staff credentials and try again.');
    }
    finally { setBusy(false); }
  }
  return <main className="sign-in">
    <div className="sign-in-brand">
      <Brand onSignIn/>
      <div className="sign-in-lockup">
        <div className="sign-in-mark">
          <img src="/brand/sign-in-logo.webp" alt="A&H Solutions" width="1200" height="675"/>
        </div>
        <p>Connecting Businesses. Empowering Growth.</p>
      </div>
      <div className="sign-in-intro">
        <p className="eyebrow">Staff portal</p>
        <h1>HR &amp; Operations</h1>
        <p>Manage people and the documents that support their work.</p>
      </div>
    </div>
    <section className="sign-in-access" aria-labelledby="sign-in-title">
      <div className="login-panel">
        <h2 id="sign-in-title">{resetting ? 'Set or reset your password' : 'Staff sign-in'}</h2>
        {!user && !resetting && <LoginRoles selected={selectedRole} onSelect={onRoleSelect}/>}
        {!auth ? <p role="alert" className="error">Firebase sign-in is not configured for this environment.</p> :
          user ? <><p role={message ? 'alert' : 'status'}>{message || 'Checking staff access…'}</p><button className="button" onClick={onSignOut}>Sign out</button></> :
          <form onSubmit={submit}>
            {resetting && <p className="login-help">Enter your work email to request a password setup link.</p>}
            {usesLocalAuth && <p className="login-help">Local preview uses demo accounts. Use your staff account on the live dashboard.</p>}
            <label>Work email<input name="email" type="email" required autoComplete="username"/></label>
            {!resetting && <div className="login-password">
              <label htmlFor="login-password">Password</label>
              <div className="login-password-input">
                <input id="login-password" name="password" type={passwordVisible ? 'text' : 'password'} required autoComplete="current-password"/>
                <button type="button" className="login-password-toggle" aria-controls="login-password"
                  aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                  onClick={() => setPasswordVisible(visible => !visible)}>
                  {passwordVisible ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}
                </button>
              </div>
            </div>}
            {message && <p role={messageIsError ? 'alert' : 'status'} className={messageIsError ? 'error' : 'login-help'}>{message}</p>}
            {error && <p role="alert" className="error">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            <button className="button primary" disabled={busy}>{resetting ? 'Send password setup link' : 'Sign in'} <ArrowUpRight size={17} aria-hidden="true"/></button>
            <button type="button" className="text-link" onClick={() => { setResetting(!resetting); setPasswordVisible(false); setNotice(''); setError(''); }}>
              {resetting ? 'Back to sign-in' : 'Set or reset your password'}
            </button>
          </form>}
        {!user && !resetting && <div className="login-portal-switch">
          <a className="text-link" href="/employee">Employee sign-in <ArrowUpRight size={15} aria-hidden="true"/></a>
        </div>}
      </div>
    </section>
  </main>;
}

type PortalSession = Staff & { role: StaffPortalRole; heldSections?: readonly string[] };

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [staff, setStaff] = useState<PortalSession | null>(null);
  const [error, setError] = useState('');
  const [initializing, setInitializing] = useState(Boolean(auth));
  const [sessionNotice, setSessionNotice] = useState<{ text: string; isError?: boolean }>();
  const signOutConfirmation = useConfirmSignOut(() => signOut(auth!));
  const [selectedRole, setSelectedRole] = useState<LoginRole>('admin');
  const attemptedRole = useRef<LoginRole | null>(null);
  useEffect(() => {
    if (!auth) return;
    let subscription = 0;
    const unsubscribe = onAuthStateChanged(auth, next => {
      const version = ++subscription;
      setUser(next);
      setStaff(null);
      setError('');
      setInitializing(false);
      if (next) setSessionNotice(undefined);
      if (next) void api<PortalSession>(next, '/session').then(async result => {
        if (version !== subscription) return;
        const requestedRole = attemptedRole.current;
        attemptedRole.current = null;
        if (requestedRole && result.role !== requestedRole) {
          const tab = staffPortalTabs[result.role];
          await signOut(auth!);
          setSessionNotice({ text: `This account uses the ${tab} tab. Select ${tab} and sign in again.`, isError: true });
          return;
        }
        setStaff(result);
      }).catch(async failure => {
        if (version !== subscription) return;
        if (failure instanceof Error && failure.message === staffPortalRoleError) {
          attemptedRole.current = null;
          await signOut(auth!);
          setSessionNotice({ text: staffPortalRoleError, isError: true });
        } else if (usesLocalAuth && failure instanceof FirebaseError && failure.code === 'auth/invalid-refresh-token') {
          try {
            await signOut(auth!);
            setSessionNotice({ text: 'Your local session expired. Sign in again with a demo account.' });
          } catch {
            if (version === subscription) setError('Your local session expired. Sign out and sign in again.');
          }
        } else setError(failure instanceof Error ? failure.message : 'Could not verify staff access.');
      });
    });
    return () => { subscription++; unsubscribe(); };
  }, []);
  if (initializing || (user && !staff && !error)) return <PortalLoading label="Checking your session"/>;
  return <>
    {user && staff ? <Workspace key={user.uid} user={user} staff={staff} onSignOut={signOutConfirmation.open}/>
      : <Login user={user} message={user ? error : sessionNotice?.text ?? ''} messageIsError={Boolean(sessionNotice?.isError)}
        selectedRole={selectedRole} onSignOut={signOutConfirmation.open}
        onRoleSelect={setSelectedRole} onAttempt={role => { attemptedRole.current = role; setSessionNotice(undefined); }}/>}
    {user && signOutConfirmation.dialog}
    <UpdateNotice/>
  </>;
}

function canOpenWorkspaceSection(key: string, staff: PortalSession) {
  if (key === 'jiofiber-offer') return canOpenWorkspaceSection('agreements', staff);
  const held = (staff.heldSections ?? comingSoon).includes(key);
  if (key === 'leave-requests') return canViewLeaveRequests(staff.role);
  if (staff.role === 'tl') return isTlRegister(key);
  if (key === 'profile-corrections') return staff.role === 'admin' && (held || Boolean(staff.employeePortalEnabled));
  if (staff.role === 'admin') return true;
  if (isModule(key)) return canReadModule(key, staff.role, staff.uid);
  return ['overview', 'employees', 'offers', 'settings'].includes(key);
}

function currentSection() {
  const [hash, query] = window.location.hash.slice(1).split('?');
  if (hash === 'offers') {
    const type = new URLSearchParams(query).get('type');
    if (type === 'jiofiber') return 'jiofiber-offer';
    if (type === 'field-survey' || type === 'political-survey-telecaller') return type;
  }
  return offerLetterTab(hash) || allLinks.some(([key]) => key === hash) ? hash : 'overview';
}

/** True when the address asks for the create form, for example #offers?new=1, even on a fresh page load. */
const asksForNew = (key: string) => currentSection() === key && new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('new') === '1';

function Workspace({ user, staff, onSignOut }: { user: User; staff: PortalSession; onSignOut: () => void }) {
  const defaultSection = staff.role === 'tl' ? 'attendance' : 'overview';
  const [section, setSection] = useState(() => {
    const key = currentSection();
    return canOpenWorkspaceSection(key, staff) ? key : defaultSection;
  });
  const [sectionQuery, setSectionQuery] = useState(() => window.location.hash.split('?')[1] ?? '');
  const [drawer, setDrawer] = useState(false);
  const [employees, setEmployees] = useState<PageResult<DirectoryEmployee>>({ items: [], next: null });
  const [offers, setOffers] = useState<PageResult<Offer>>({ items: [], next: null });
  const [selected, setSelected] = useState<Offer | null>(null);
  const [offerPreviewOnly, setOfferPreviewOnly] = useState(false);
  const [archived, setArchived] = useState<ModuleRecord | null>(null);
  const [profile, setProfile] = useState<DirectoryEmployee | null>(null);
  const [editEmployee, setEditEmployee] = useState(false);
  const [profileRequest, setProfileRequest] = useState(0);
  const [documentChooser, setDocumentChooser] = useState<{ name: string; documents: ReturnType<typeof employeeDocumentEntries> } | null>(null);
  const documentPreviewRequest = useRef(0);
  const [onboardingProjects, setOnboardingProjects] = useState<ModuleOptions['projects']>([]);
  const [onboardingProjectId, setOnboardingProjectId] = useState('');
  const [createEmployee, setCreateEmployee] = useState(() => asksForNew('employees'));
  const [offerEmployeeId, setOfferEmployeeId] = useState('');
  const [offerEmployeeDetails, setOfferEmployeeDetails] = useState<{ id: string; employee?: Employee; error?: string }>();
  const [offerEmployees, setOfferEmployees] = useState<{ id: string; label: string }[] | null>(null);
  const [offerEmployeeError, setOfferEmployeeError] = useState('');
  const [createOffer, setCreateOffer] = useState(() => asksForNew('offers'));
  const [query, setQuery] = useState('');
  const [employeeRevision, setEmployeeRevision] = useState(0);
  const [employeeModel, setEmployeeModel] = useState('');
  const [employeeStatus, setEmployeeStatus] = useState('');
  const [additionalEmployees, setAdditionalEmployees] = useState<{ key: string; items: DirectoryEmployee[]; next: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingRegister, setLoading] = useState(false);
  const [loadedPath, setLoadedPath] = useState<string | null>(null);
  const registerLoad = useRef(0);
  const activeRegister = useRef<string | null>(null);
  const [error, setError] = useState('');
  const [pdf, setPdf] = useState<PdfPreviewSource | null>(null);
  const canRead = staff.role === 'admin' || staff.role === 'hr';
  const held = staff.heldSections ?? comingSoon;
  const isSoon = (key: string) => held.includes(key);
  const canAssignOnboardingProject = staff.role === 'admin' && !isSoon('projects');
  useEffect(() => {
    if (!createEmployee || section !== 'employees' || !canAssignOnboardingProject) return;
    let active = true;
    void api<ModuleOptions>(user, '/modules/projects/options').then(result => {
      if (active) setOnboardingProjects(result.projects.filter(project => project.module === 'projects'));
    }).catch(failure => { if (active) setError((failure as Error).message); });
    return () => { active = false; };
  }, [user, section, createEmployee, canAssignOnboardingProject]);

  const loadEmployeeCode = useCallback(() => api<{ code: string }>(user, '/employees/next-code'), [user]);
  const checkEmployeeCode = useCallback((code: string, exclude?: string) => {
    const params = new URLSearchParams({ code });
    if (exclude) params.set('exclude', exclude);
    return api<{ occupied: boolean }>(user, '/employees/code-availability?' + params);
  }, [user]);

  const employeeParams = new URLSearchParams();
  if (employeeModel) employeeParams.set('model', employeeModel);
  if (employeeStatus) employeeParams.set('status', employeeStatus);
  const employeePath = '/employees?pay=1' + (employeeParams.size ? '&' + employeeParams : '');
  const employeeSearch = useSearch<DirectoryEmployee>(user, employeePath, canRead && section === 'employees' && !isSoon('employees') ? query : '', canRead && section === 'employees' && !isSoon('employees') && employeeParams.size > 0, employeeRevision);
  const employeeSearchKey = JSON.stringify([employeePath, query.trim(), employeeRevision]);
  const employeeSearchPage = additionalEmployees?.key === employeeSearchKey ? additionalEmployees : null;
  const [offerRevision, setOfferRevision] = useState(0);
  const offerParams = new URLSearchParams(sectionQuery);
  const isOfferQueue = offerParams.get('queue') === 'review';
  const offerHistory = section === 'offers' && !isOfferQueue && ['history', 'voided', 'cleanup'].includes(offerParams.get('view') ?? '');
  const showOfferForm = createOffer && section === 'offers' && canRead && !isSoon('offers') && !offerHistory;
  useEffect(() => {
    if (!showOfferForm) return;
    let active = true;
    setOfferEmployees(null);
    setOfferEmployeeError('');
    void api<{ id: string; label: string }[]>(user, '/offers/options')
      .then(choices => { if (active) setOfferEmployees(choices); })
      .catch(failure => { if (active) setOfferEmployeeError((failure as Error).message); });
    return () => { active = false; };
  }, [user, showOfferForm]);

  useEffect(() => {
    if (!showOfferForm || !offerEmployeeId) return;
    let active = true;
    void api<Employee>(user, '/offers/options/' + encodeURIComponent(offerEmployeeId))
      .then(employee => { if (active) setOfferEmployeeDetails({ id: offerEmployeeId, employee }); })
      .catch(failure => { if (active) setOfferEmployeeDetails({ id: offerEmployeeId, error: (failure as Error).message }); });
    return () => { active = false; };
  }, [user, showOfferForm, offerEmployeeId]);
  const chosenOfferEmployee = offerEmployeeDetails?.id === offerEmployeeId ? offerEmployeeDetails : undefined;

  const offersPath = isOfferQueue ? '/offers?queue=review' : offerHistory ? '/offers?view=history' : '/offers?view=current&kind=salary';
  const registerPath = canRead
    ? section === 'employees' && !isSoon('employees') ? '/employees'
      : section === 'offers' && !isSoon('offers') ? offersPath : null
    : null;
  const loading = Boolean(registerPath && (loadingRegister || loadedPath !== registerPath));
  const offerSearch = useSearch<Offer>(user, offersPath, canRead && section === 'offers' && !isSoon('offers') && !isOfferQueue ? query : '', false, offerRevision);

  useEffect(() => {
    let accepted = window.location.hash;
    const update = () => {
      if (unsavedWording.current && window.location.hash !== accepted) {
        if (!window.confirm('You have unsaved changes to document wording. Leave without saving?')) { window.history.replaceState(null, '', accepted); return; }
        unsavedWording.current = false;
      }
      const key = currentSection();
      if (!canOpenWorkspaceSection(key, staff) || window.location.hash.split('?')[0] === '#credentials') {
        window.history.replaceState(null, '', '#' + defaultSection);
      }
      accepted = window.location.hash;
      const next = currentSection(), nextQuery = window.location.hash.split('?')[1] ?? '';
      const wantsNew = new URLSearchParams(nextQuery).get('new') === '1';
      setOfferEmployeeId('');
      if (next !== 'employees') setOnboardingProjectId('');
      documentPreviewRequest.current++;
      setDocumentChooser(null);
      setSection(next); setSectionQuery(nextQuery); setEditEmployee(false); setQuery(''); setSelected(null); setOfferPreviewOnly(false); setArchived(null); setProfile(null);
      setCreateEmployee(wantsNew && next === 'employees'); setCreateOffer(wantsNew && next === 'offers'); setDrawer(false);
    };
    if (!canOpenWorkspaceSection(currentSection(), staff) || window.location.hash.split('?')[0] === '#credentials') update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, [staff, defaultSection]);

  const reload = useCallback(async () => {
    const path = activeRegister.current;
    if (!path) return;
    const load = ++registerLoad.current;
    setLoading(true);
    setError('');
    try {
      if (path === '/employees') {
        setAdditionalEmployees(null);
        const page = await api<PageResult<DirectoryEmployee>>(user, '/employees?pay=1');
        if (registerLoad.current !== load) return;
        setEmployees(page);
        setEmployeeRevision(value => value + 1);
      } else {
        const page = await api<PageResult<Offer>>(user, path);
        if (registerLoad.current !== load) return;
        setOffers(page);
        setOfferRevision(value => value + 1);
      }
    } catch (failure) {
      if (registerLoad.current === load) {
        if (path === '/employees') setEmployees({ items: [], next: null });
        else setOffers({ items: [], next: null });
        setError((failure as Error).message);
      }
    } finally {
      if (registerLoad.current === load) {
        setLoadedPath(path);
        setLoading(false);
      }
    }
  }, [user]);
  useEffect(() => {
    activeRegister.current = registerPath;
    void reload();
    return () => {
      activeRegister.current = null;
      registerLoad.current++;
    };
  }, [registerPath, reload]);
  useEffect(() => {
    setPdf(null);
    if (!selected) return;
    let cancelled = false;
    let url: string | undefined;
    void pdfBlob(user, staff, { kind: 'offers', record: selected }).then(blob => {
      if (!cancelled) { url = URL.createObjectURL(blob); setPdf({ url, blob }); }
    }).catch(failure => { if (!cancelled) setError(failure.message); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [user, staff, selected]);

  const del = useDelete(user, async target => {
    if (target.type === 'offers') {
      setSelected(previous => previous?.id === target.id ? null : previous);
      setOfferRevision(previous => previous + 1);
    } else if (target.type === 'employees') {
      setProfile(null); setEditEmployee(false);
    }
    await reload();
  });

  async function run(task: () => Promise<void>) {
    setBusy(true); setError('');
    try { await task(); } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  function openOfferPreview(offer: Offer) {
    setOfferPreviewOnly(true);
    setSelected(offer);
  }
  async function previewEmployeeDocuments(employee: DirectoryEmployee) {
    const request = ++documentPreviewRequest.current;
    setError('');
    try {
      const archive = await api<EmployeeDocumentArchive>(user, `/employees/${employee.id}/documents`);
      if (request !== documentPreviewRequest.current) return;
      const documents = employeeDocumentEntries(archive, { onOpenOffer: openOfferPreview, onOpenDocument: setArchived });
      if (documents.length === 1) documents[0].open();
      else setDocumentChooser({ name: employee.name, documents });
    } catch (failure) {
      if (request === documentPreviewRequest.current) setError((failure as Error).message);
    }
  }
  async function saveOfferDraft(data: Record<string, unknown>) {
    setBusy(true);
    try {
      const offer = await api<Offer>(user, '/offers', data);
      setCreateOffer(false); setOfferEmployeeId(''); setSelected(offer); await reload();
    } finally {
      setBusy(false);
    }
  }
  async function action(offer: Offer, name: OfferAction) {
    await run(async () => {
      let updated = await api<Offer>(user, `/offers/${offer.id}/action`, { action: name });
      // The server reserved the issue; the official PDF is built here and uploaded to complete it.
      if (updated.state === 'issuing') {
        try {
          updated = await finishIssue<Offer>(user, { kind: 'offers', record: updated });
        } catch (error) {
          setSelected(updated);
          await reload();
          throw error;
        }
      }
      setSelected(updated); await reload();
    });
  }
  async function loadMore(kind: 'employees' | 'offers') {
    const cursor = kind === 'employees' ? employees.next : offers.next;
    if (!cursor || loadedPath !== registerPath) return;
    const load = registerLoad.current;
    await run(async () => {
      const path = `${kind === 'offers' ? offersPath + '&' : '/employees?pay=1&'}cursor=${encodeURIComponent(cursor)}`;
      if (kind === 'employees') {
        const result = await api<PageResult<DirectoryEmployee>>(user, path);
        if (registerLoad.current === load) setEmployees(previous => ({ items: [...previous.items, ...result.items], next: result.next }));
      } else {
        const result = await api<PageResult<Offer>>(user, path);
        if (registerLoad.current === load) setOffers(previous => ({ items: [...previous.items, ...result.items], next: result.next }));
      }
    });
  }

  async function loadMoreEmployeeMatches(cursor: string) {
    await run(async () => {
      const params = new URLSearchParams(employeeParams);
      params.set('pay', '1');
      params.set('q', query.trim());
      params.set('cursor', cursor);
      const result = await api<PageResult<DirectoryEmployee>>(user, '/employees?' + params);
      setAdditionalEmployees(previous => ({
        key: employeeSearchKey,
        items: [...(previous?.key === employeeSearchKey ? previous.items : []), ...result.items],
        next: result.next,
      }));
    });
  }

  const letterTab = offerLetterTab(section);
  const jioFiberOffer = letterTab?.key === 'jiofiber-offer';
  const sidebarSection = letterTab ? 'offers' : section;
  const sectionHeld = isSoon(jioFiberOffer ? 'agreements' : section);
  const title = allLinks.find(([key]) => key === sidebarSection)?.[1] ?? 'Overview';
  const localEmployees = employees.items.filter(employee => `${employee.name} ${employee.code} ${employee.title} ${employee.project} ${employee.manager}`.toLowerCase().includes(query.toLowerCase()));
  const initialTemplateDoc = new URLSearchParams(sectionQuery).get('doc') === 'agreement' ? 'agreement' : 'offer';
  const localOffers = (loadedPath === offersPath ? offers.items : []).filter(offer =>
    isDocumentHistory(offer) === offerHistory &&
    `${offer.employee.name} ${offer.employee.code} ${offerStatus[offer.state]}`.toLowerCase().includes(query.toLowerCase()));
  const filteredEmployees = employeeSearch
    ? [...(employeeSearch.items ?? []), ...(employeeSearchPage?.items ?? [])]
    : localEmployees;
  const nextEmployeeMatch = employeeSearchPage ? employeeSearchPage.next : employeeSearch?.more;
  const employeesPending = loading || Boolean(employeeSearch && !employeeSearch.items && !employeeSearch.failed);
  const filteredOffers = offerSearch?.items ?? localOffers;

  const mobileLinks = [
    ...(staff.role === 'tl' ? [] : [{ key: 'overview', label: 'Home', Icon: LayoutDashboard }]),
    ...([{ key: 'attendance', label: 'Attendance', Icon: CalendarCheck },
      { key: 'offers', label: 'Offer letters', Icon: FileText },
      { key: 'payslips', label: 'Payslips', Icon: Receipt },
      { key: 'projects', label: 'Projects', Icon: BriefcaseBusiness }] as const)
      .filter(({ key }) => !held.includes(key) && canOpenWorkspaceSection(key, staff)).slice(0, 2),
  ];

  return <div className="workspace">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <aside className={drawer ? 'sidebar open' : 'sidebar'} aria-label="Workspace navigation">
      <div className="side-top"><Brand/><button className="icon-button drawer-close" aria-label="Close navigation" onClick={() => setDrawer(false)}><X size={19}/></button></div>
      <nav aria-label="Main sections">{groups.map(group => ({
        name: group.name, links: group.links.filter(([key]) => canOpenWorkspaceSection(key, staff)),
      })).filter(group => group.links.length).map(group => <div className="nav-group" key={group.name}>
        <p>{group.name}</p>
        {group.links.map(([key, name, Icon]) => <a href={`#${key}`} key={key} aria-current={key === sidebarSection ? 'page' : undefined} onClick={() => setDrawer(false)}><Icon size={17}/><span>{name}</span>{held.includes(key) && <span className="soon-tag" title="Coming soon">Soon</span>}</a>)}
      </div>)}</nav>
      <section className="sidebar-account" aria-label="Signed-in account">
        <div><strong>{staff.displayName}</strong><small>{roleNames[staff.role]}</small></div>
        <button className="button sidebar-sign-out" onClick={onSignOut}><LogOut size={14} aria-hidden="true"/> Sign Out</button>
      </section>
      <div className="side-footer">A&amp;H <span> / </span>Staff portal</div>
    </aside>
    {!drawer && <nav className="mobile-dock" aria-label="Quick navigation">
      {mobileLinks.map(({ key, label, Icon }) => <a key={key} href={'#' + key} aria-current={sidebarSection === key ? 'page' : undefined}>
        <Icon size={19} aria-hidden="true"/><span>{label}</span>
      </a>)}
      <button type="button" onClick={() => setDrawer(true)}><Menu size={19} aria-hidden="true"/><span>Menu</span></button>
    </nav>}
    {drawer && <button className="drawer-backdrop" aria-label="Close navigation" onClick={() => setDrawer(false)}/>}
    <div className="work-area">
      <header className="topbar">
        <div className="location"><img className="mobile-top-logo" src="/brand/logo-mark.webp" alt="" width="28" height="28"/><span>Staff portal</span><span className="slash">/</span><strong>{title}</strong></div>
        <div className="identity"><div className="initial" aria-hidden="true">{staff.displayName.charAt(0)}</div><div><strong>{staff.displayName}</strong><small>{roleNames[staff.role]}</small></div><button type="button" className="icon-button topbar-sign-out" aria-label="Sign out" onClick={onSignOut}><LogOut size={18} aria-hidden="true"/></button></div>
      </header>
      <main id="main-content" className="content">
        {!sectionHeld && (section !== 'staff-access' && section !== 'leave-requests' && (section !== 'profile-corrections' || !staff.employeePortalEnabled)) && section !== 'attendance' && section !== 'overview' && section !== 'projects' && section !== 'employees' && section !== 'deployed-employees' && !letterTab && section !== 'agreements' && section !== 'experience' && section !== 'letterhead' && section !== 'payslips' && section !== 'performance' && !((section === 'templates' || section === 'audit') && !isSoon(section) && staff.role === 'admin') && !(section === 'reports' && !isSoon(section)) && (section !== 'government' || sectionQuery === 'records=1') && <div className="page-head"><div><p className="eyebrow">HR &amp; Operations</p><h1>{title}</h1></div>
        </div>}
        {error && <div className="error" role="alert">{error} {registerPath
          ? <button onClick={() => void reload()}>Refresh records</button>
          : <button onClick={() => setError('')}>Dismiss</button>}</div>}
        {section === 'overview' && <Overview user={user} staff={staff} soon={held} onNavigate={hash => { window.location.hash = hash; }}
          onView={record => void run(async () => {
            if (record.module === 'offers') setSelected(await api<Offer>(user, '/offers/' + record.id + '/record'));
            else setArchived(await api<ModuleRecord>(user, '/modules/' + record.module + '/' + record.id + '/record'));
          })}/>}
        {ready.has(section) && section !== 'overview' && !canRead && <p role="alert" className="error">This register is restricted to HR staff and administrators.</p>}
        {sectionHeld && <ComingSoon title={letterTab?.label ?? title} showOverviewLink={staff.role !== 'tl'}/>}
        {section === 'employees' && canRead && !isSoon('employees') && <div className="staff-employees-page">
          <div className="module-intro employee-intro"><div><h1>Employees &amp; Onboarding</h1>
            <p>Add personnel records, configure On-Roll or Target-Based pay, and prepare offer letters.</p></div>
            <div className="header-actions">
              <button className="button primary" onClick={() => { setCreateEmployee(true); setProfile(null); }}><UserPlus size={17}/> Add Employee</button>
            </div>
          </div>
          <EmployeeTools user={user} onChanged={reload}/>
          {createEmployee && <EmployeeForm canDraftOffer={!isSoon('offers')} loadEmployeeCode={loadEmployeeCode} checkEmployeeCode={checkEmployeeCode}
            projects={canAssignOnboardingProject ? onboardingProjects : undefined}
            selectedProjectId={onboardingProjectId} onProjectChange={setOnboardingProjectId}
            addProjectHref={canAssignOnboardingProject ? '#projects?new=1' : undefined}
            onCancel={() => { setCreateEmployee(false); setOnboardingProjectId(''); }} onSave={async (fields, openOffer, issueDate) => {
            const saved = await api<Employee>(user, '/employees', { ...fields, offerLetterDate: issueDate });
            setCreateEmployee(false); setOnboardingProjectId(''); setProfile({ ...saved, engagementPay: saved.manualEngagementPay });
            if (openOffer && saved.status === 'Active') window.location.hash = '#offers';
            else await reload();
          }}/>}
          {profile && editEmployee && <EmployeeForm key={profile.id} employee={profile} checkEmployeeCode={checkEmployeeCode} onCancel={() => setEditEmployee(false)} onSave={async fields => {
            const saved = await api<Employee>(user, '/employees/' + profile.id, { ...fields, manualEngagementPay: fields.manualEngagementPay ?? null, revision: profile.revision ?? null });
            const engagementPay = saved.manualEngagementPay ?? (saved.compensation.model === 'fixed' && compensationSummary(saved.compensation).monthlyFixed === 0
              ? (profile.manualEngagementPay ? undefined : profile.engagementPay) : undefined);
            setProfile({ ...saved, engagementPay }); setEditEmployee(false); await reload();
          }}/>}
          <div className="panel employee-directory-filters">
              <label className="search"><Search size={17}/><input aria-label="Search employees" value={query} onChange={event => { setQuery(event.target.value); setAdditionalEmployees(null); }} placeholder="Search employees"/></label>
              <PortalSelect label="Compensation model filter" value={employeeModel} onChange={value => { setEmployeeModel(value); setAdditionalEmployees(null); }}>
                <option value="">All compensation models</option>
                <option value="fixed">On-Roll</option><option value="target">Target-Based</option>
                {Object.entries(engagementPayLabels).map(([model, label]) => <option key={model} value={model}>{label}</option>)}
              </PortalSelect>
              <PortalSelect label="Employment status filter" value={employeeStatus} onChange={value => { setEmployeeStatus(value); setAdditionalEmployees(null); }}>
                <option value="">All statuses</option><option>Active</option><option>On leave</option><option>Inactive</option>
              </PortalSelect>
            </div>
          <section className="panel employee-directory-panel" aria-label="Employee directory">
            {employeesPending && !filteredEmployees.length ? <SkeletonTable columns={6}/> : filteredEmployees.length > 0 && <div className="table-wrap stack"><table className="employee-directory"><thead><tr>
              <th scope="col">Employee</th><th scope="col">Role &amp; manager</th><th scope="col">Assigned project</th><th scope="col">Salary layout</th><th scope="col">Status</th><th scope="col">Actions</th>
            </tr></thead><tbody>{filteredEmployees.map(employee => {
              const compensation = employee.compensation;
              const pay = compensationSummary(compensation);
              return <tr key={employee.id}>
                <td data-label="Employee"><button className="table-link" onClick={() => { setEditEmployee(false); setProfile(employee); }}>{employee.name}</button><small>{employee.code}{employee.phone && ' · ' + employee.phone}</small></td>
                <td data-label="Role & manager">{employee.title}<small>Mgr: {employee.manager}</small></td>
                <td data-label="Assigned project"><span className="employee-project-pill">{employee.project}</span></td>
                <td data-label="Salary layout">{employee.engagementPay ? <>
                  {engagementPayLabels[employee.engagementPay.model]}<small>{engagementAmount(employee.engagementPay)}</small>
                </> : <>
                  {compensation.model === 'target' ? 'Target-Based' : 'On-Roll'}<small>{compensation.model === 'target'
                    ? `₹${formatMoney(compensation.base)} base + ₹${formatMoney(pay.monthlyIncentive)} incentive · ${compensation.monthlyTarget} target (${pay.probationTarget} at 80%)`
                    : `₹${formatMoney(pay.monthlyFixed)} monthly gross`}</small>
                </>}</td>
                <td data-label="Status"><span className="status">{employee.status}</span></td>
                <td data-label="Actions"><div className="employee-row-actions">
                  <button className="icon-button" title="Preview issued documents" aria-label={`Open issued documents for ${employee.name}`} onClick={() => void previewEmployeeDocuments(employee)}><Eye size={16}/></button>
                  <button className="icon-button" title="Edit employee" aria-label={`Edit ${employee.name}`} onClick={() => { setCreateEmployee(false); setProfile(employee); setEditEmployee(true); }}><Pencil size={16}/></button>
                  {staff.role === 'admin' && <button className="icon-button delete-action" title="Delete employee" aria-label={`Delete ${employee.name}`} onClick={() => del.ask({ type: 'employees', id: employee.id, name: employee.name })}><Trash2 size={16}/></button>}
                  <button className="button employee-documents-action" onClick={() => {
                    setCreateEmployee(false); setEditEmployee(false); setProfile(employee);
                    setProfileRequest(value => value + 1);
                  }}><FileText size={14}/> View documents</button>
                </div></td>
              </tr>;
            })}</tbody></table></div>}
            {!filteredEmployees.length && !employeesPending && !employeeSearch?.failed && (query.trim() || employeeParams.size
              ? <Empty icon={Search} title="No employees match" hint="Try a different search or clear the filters."><button className="button" onClick={() => { setQuery(''); setEmployeeModel(''); setEmployeeStatus(''); setAdditionalEmployees(null); }}>Clear filters</button></Empty>
              : <Empty icon={Search} title="No employees yet" hint="Add the first employee, or import a CSV file from CSV tools."/>)}
            {nextEmployeeMatch && <button className="button more" disabled={busy} onClick={() => void loadMoreEmployeeMatches(nextEmployeeMatch)}>Load more matches</button>}
            {employeeSearch?.failed && <p className="error" role="alert">{employeeSearch.failed}</p>}
            {!employeeSearch && employees.next && <button className="button more" disabled={busy} onClick={() => void loadMore('employees')}>Load more</button>}
          </section>
          {profile && !editEmployee && <EmployeeProfileCard key={profile.id} user={user} employee={profile} profileRequest={profileRequest}
            managePortal={staff.role === 'admin' && staff.employeePortalEnabled}
            onClose={() => setProfile(null)} onEdit={() => setEditEmployee(true)}
            onDelete={staff.role === 'admin' ? () => del.ask({ type: 'employees', id: profile.id, name: profile.name }) : undefined}
            onOpen={openOfferPreview} onOpenArchive={setArchived}/>}
        </div>}
        {letterTab && <nav className="offer-letter-tabs" aria-label="Offer letter types">
          {offerLetterTabs.filter(tab => canOpenWorkspaceSection(tab.key, staff)).map(tab => {
            const Icon = offerTabIcons[tab.key];
            return <a key={tab.key} href={tab.href} data-letter-type={tab.key} aria-current={tab.key === section ? 'page' : undefined}>
              <span className="offer-letter-tab-icon"><Icon size={19} aria-hidden="true"/></span>
              <span>{tab.label}</span>
            </a>;
          })}
        </nav>}
        {section === 'offers' && canRead && !isSoon('offers') && <div className="offer-center">
          <header className="offer-center-header">
            <div><h1>{offerHistory ? 'Voided offer history' : 'Offer Letters Center'}</h1>
              <p>{offerHistory
                ? 'Earlier versions and voided offer letters.' : 'Draft, preview, and download offer letters.'}</p></div>
            <div className="offer-center-controls">
              <ReportButton user={user} report={offerHistory || isOfferQueue ? "offers" : "salary-offers"}/>
              {!offerHistory && <button className="button primary" onClick={() => { setOfferEmployeeId(''); setCreateOffer(true); setSelected(null); }}><Plus size={16}/> New offer letter</button>}
            </div>
          </header>
          <div className="offer-register-toolbar">
            <nav className="offer-register-views" aria-label="Offer register views">
              <a href="#offers?view=history" aria-current={offerHistory ? 'page' : undefined}><History size={16} aria-hidden="true"/> Offer history</a>
            </nav>
            <div className="offer-register-tools">
              <label className="search"><Search size={16}/><input aria-label="Search offers" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search employee or ID"/></label>
            </div>
          </div>
          {showOfferForm && <section className="record-form offer-draft-form" aria-labelledby="offer-draft-title">
            <h2 id="offer-draft-title">Draft an offer letter</h2>
            <div className="portal-select-field agreement-card">
              <span>Auto-fill from existing employee (optional)</span>
              <PortalSelect label="Employee" value={offerEmployeeId} onChange={id => { setOfferEmployeeDetails(undefined); setOfferEmployeeId(id); }} disabled={busy || !offerEmployees?.length}>
                <option value="">— Enter details manually —</option>
                {offerEmployees?.map(employee => <option key={employee.id} value={employee.id}>{employee.label}</option>)}
              </PortalSelect>
              {offerEmployeeError ? <p className="error" role="alert">{offerEmployeeError}</p>
                : !offerEmployees ? <p className="form-hint" role="status">Loading employees…</p>
                : !offerEmployees.length && <p className="form-hint">No active employees are available for selection.</p>}
            </div>
            {offerEmployeeId && !chosenOfferEmployee?.employee
              ? chosenOfferEmployee?.error ? <p role="alert" className="error">{chosenOfferEmployee.error}</p>
                : <p role="status" className="form-hint">Loading employee details…</p>
              : <>
                <p className="form-hint">{offerEmployeeId ? 'Changes apply to this offer letter only.' : 'The employee is added or linked when the offer is issued.'}</p>
                <EmployeeForm key={offerEmployeeId || 'manual'} offerOnly employee={chosenOfferEmployee?.employee}
                  loadEmployeeCode={loadEmployeeCode} checkEmployeeCode={checkEmployeeCode}
                  onSave={async (employee, _openOffer, letterDate) => {
                    setError('');
                    if (!offerEmployeeId) {
                      await saveOfferDraft({ employee, letterDate });
                      return;
                    }
                    const { code: _code, ...terms } = employee;
                    await saveOfferDraft({ employeeId: offerEmployeeId, terms, letterDate });
                  }}
                  onCancel={() => setCreateOffer(false)}/>
              </>}
          </section>}
          <section aria-label="Offer letter register">
            {loading && !filteredOffers.length ? <SkeletonTable columns={4}/> : filteredOffers.length > 0 && <div className="offer-card-grid">
              {filteredOffers.map(offer => {
                const { employee } = offer;
                const compensation = employee.compensation;
                const targetBased = compensation.model === 'target';
                const status = offer.localReference ? 'Sample' : offer.state === 'issued' ? documentStatus(offer) : offerStatus[offer.state];
                const date = offer.issuedAt ?? offer.letterDate;
                return <article className="panel offer-card" key={offer.id} data-offer-id={offer.id}>
                  <div className="offer-card-meta"><span className="offer-card-code">{employee.code}</span>
                    <span className={`status ${offer.state}`}>{status}</span></div>
                  <h2>{employee.name}</h2>
                  <p>{employee.title}</p>
                  <dl>
                    <div><dt>Project</dt><dd>{employee.project}</dd></div>
                    <div><dt>Manager</dt><dd>{employee.manager}</dd></div>
                    <div><dt>{offer.issuedAt || offer.localReference ? 'Issue date' : 'Letter date'}</dt><dd><time dateTime={date}>{displayDate(date)}</time></dd></div>
                    <div><dt>Compensation</dt><dd>{offer.engagement ? engagementPayLabels[offer.engagement.model] : targetBased ? 'Target-Based' : 'On-Roll'}<small>{offer.engagement
                      ? `₹${formatMoney(offer.engagement.amount)} ${offerEngagementUnit(offer.engagement)}`
                      : targetBased
                      ? `₹${formatMoney(compensation.base)} base + ₹${formatMoney(compensation.incentive)} incentive`
                      : `₹${formatMoney(compensationSummary(compensation).monthlyFixed)} monthly gross`}</small></dd></div>
                  </dl>
                  <div className="actions">
                    <button className="button offer-card-open" onClick={() => { setError(''); setSelected(offer); }}><FileText size={16}/> Open offer letter</button>
                    <PdfPreviewButton documentName={employee.name} onClick={() => { setError(''); setOfferPreviewOnly(true); setSelected(offer); }}/>
                    {staff.role === 'admin' && offer.state === 'draft' && !offer.localReference &&
                      <button type="button" className="button offer-card-discard" title="Discard draft" aria-label={'Discard draft offer for ' + employee.name} disabled={busy}
                        onClick={() => del.ask({ type: 'offers', id: offer.id, name: employee.name, discardDraft: true })}><Trash2 size={16} aria-hidden="true"/><span>Discard</span></button>}
                    {offerHistory && staff.role === 'admin' && offer.voidedAt &&
                      <button type="button" className="icon-button delete-action" title="Delete offer letter" aria-label={'Delete offer letter for ' + employee.name} disabled={busy}
                        onClick={() => del.ask({ type: 'offers', id: offer.id, name: employee.name })}><Trash2 size={17} aria-hidden="true"/></button>}
                  </div>
                </article>;
              })}
            </div>}
            {!filteredOffers.length && !loading && (query.trim()
              ? <Empty icon={Search} title={`No offer letters match “${query.trim()}”`} hint="Check the spelling, or search by employee ID."><button className="button" onClick={() => setQuery('')}>Clear search</button></Empty>
              : offerHistory ? <Empty icon={FileText} title="No previous offer letters" hint="Earlier versions and voided letters appear here."/>
              : isOfferQueue ? <Empty icon={FileText} title="No offer letters are waiting" hint="Everything has been reviewed."/>
                : <Empty icon={FileText} title="No offer letters yet" hint="Use “New offer letter” to draft the first one."/>)}
            {isOfferQueue && <div className="record-actions"><a href="#offers" className="text-link">View all offers</a></div>}
            {offerSearch?.more && <p className="empty">Showing the first matches. Type more of the name or code to narrow them.</p>}
            {!loading && !offerSearch && !isOfferQueue && offers.next && <button className="button more" disabled={busy} onClick={() => void loadMore('offers')}>Load more</button>}
          </section>
        </div>}
        {section === 'letterhead' && !isSoon(section) && staff.role === 'admin' &&
          <OfficialLetterhead key={user.uid} user={user} canStamp/>}
        {section === 'templates' && !isSoon(section) && (staff.role === 'admin' ? <TemplateEditor key={initialTemplateDoc} user={user} initialDoc={initialTemplateDoc}/> : <p role="alert" className="error">Only administrators can change document wording.</p>)}
        {section === 'audit' && !isSoon(section) && (staff.role === 'admin' ? <AuditLog user={user}/> : <p role="alert" className="error">Only administrators can view the activity log.</p>)}
        {section === 'staff-access' && (staff.role === 'admin'
          ? <Suspense fallback={<SkeletonTable columns={4}/>}><StaffAccess user={user}/></Suspense>
          : <p role="alert" className="error">Only administrators can manage staff access.</p>)}
        {section === 'reports' && !isSoon(section) && canReadModule('reports', staff.role, staff.uid) &&
          <FieldReports key={sectionQuery} user={user} staff={staff} queue={new URLSearchParams(sectionQuery).get('states') ?? ''}/>}
        {section === 'profile-corrections' && !isSoon(section) && (staff.role === 'admin' && staff.employeePortalEnabled ? <AdminProfileCorrections user={user}/> : <p role="alert">Only administrators can review profile corrections.</p>)}
        {section === 'leave-requests' && !isSoon(section) && (canViewLeaveRequests(staff.role) && <AdminLeavePage user={user} canManage={staff.role === 'admin'}/>)}
        {section === 'settings' && <ChangePassword user={user}/>}
        {section === 'settings' && staff.role === 'admin' && <EmployeePortalSettings user={user} employeeAccessEnabled={Boolean(staff.employeePortalEnabled)}/>}
        {section === 'deployed-employees' && !isSoon(section) && staff.role === 'admin' && <Suspense fallback={<SkeletonTable columns={8}/>}><DeployedEmployees user={user}/></Suspense>}
        {((isModule(section) && section !== 'reports') || jioFiberOffer) && !sectionHeld && <ModuleRegister key={section + sectionQuery} templateEditingHeld={isSoon('templates')} module={jioFiberOffer || (section === 'government' && sectionQuery !== 'records=1' && canReadModule('agreements', staff.role)) ? 'agreements' : section as ModuleRecord['module']} jioFiberOffer={jioFiberOffer} governmentOnly={section === 'government' && sectionQuery !== 'records=1' && canReadModule('agreements', staff.role)} user={user} staff={staff} openNewProject={section === 'projects' && new URLSearchParams(sectionQuery).get('new') === '1'} queue={new URLSearchParams(sectionQuery).get('states') ?? ''} documentHistory={['history', 'voided'].includes(new URLSearchParams(sectionQuery).get('view') ?? '')}/>}
        {documentChooser && <EmployeeDocumentChooser {...documentChooser} onClose={() => setDocumentChooser(null)}/>}
        {archived && <ModuleDocument user={user} staff={staff} record={archived} previewOnly onClose={() => setArchived(null)}/>}
        {selected && <DocumentViewer key={selected.id + (selected.voidedAt ?? '')} offer={selected} staff={staff} pdf={pdf} busy={busy} error={error} previewOnly={offerPreviewOnly}
          onClose={() => { setSelected(null); setOfferPreviewOnly(false); }} onAction={name => void action(selected, name)}
          onDiscardDraft={() => del.ask({ type: 'offers', id: selected.id, name: selected.employee.name, discardDraft: true })} onRevision={(name, reason) => void run(async () => {
          const result = await api<Offer | { discarded: true }>(user, '/offers/' + selected.id + '/revision', { action: name, reason });
          setSelected('discarded' in result ? null : result);
          await reload();
        })}/>}
      </main>
    </div>
    {del.dialog}
  </div>;
}

function engagementAmount(pay: NonNullable<DirectoryEmployee['engagementPay']>) {
  const amount = '₹' + formatMoney(pay.amount);
  switch (pay.model) {
    case 'target-linked': return amount + '/month at target' + (pay.target ? ' · ' + pay.target.toLocaleString('en-IN') + ' activations' : '');
    case 'retainer': return amount + '/month' + (pay.target ? ` at target · ${pay.target.toLocaleString('en-IN')} units` : '');
    case 'monthly-salary': return amount + '/month';
    case 'daily-rate': return amount + '/day';
    case 'per-survey': return amount + ' per survey';
    default: return amount;
  }
}

function EmployeeProfileCard({ user, employee, managePortal, profileRequest, onOpen, onOpenArchive, onClose, onEdit, onDelete }: {
  user: User; employee: DirectoryEmployee; managePortal?: boolean; onOpen: (offer: Offer) => void; onOpenArchive: (record: ModuleRecord) => void;
  profileRequest: number; onClose: () => void; onEdit: () => void; onDelete?: () => void;
}) {
  const [archive, setArchive] = useState<EmployeeDocumentArchive | null>(null);
  const [error, setError] = useState('');
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    card.current?.focus({ preventScroll: true });
    card.current?.scrollIntoView({ block: 'start' });
  }, [profileRequest]);
  useEffect(() => {
    let live = true;
    void api<EmployeeDocumentArchive>(user, `/employees/${employee.id}/documents`)
      .then(result => { if (live) setArchive(result); }).catch(failure => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [employee.id, user]);

  const details = [
    ['Phone', employee.phone], ['Emergency Contact', employee.emergencyContact],
    ['Email', employee.email], ['Date of Birth', employee.dateOfBirth && displayDate(employee.dateOfBirth)],
    ['Joining Date', displayDate(employee.joiningDate)], ['Department', employee.department],
    ['Location', employee.location], ['Reporting Manager', employee.manager],
    ['Assigned Project', employee.project], ['Active Status', employee.status],
  ];
  const compensation = employee.compensation;
  const pay = compensationSummary(compensation);
  const inr = (value: number) => '₹' + (value / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const targetBased = compensation.model === 'target';
  const amounts = targetBased ? [
    ['Base Salary', inr(compensation.base)], ['Incentive (at 100%)', inr(pay.monthlyIncentive)],
    ['Monthly Target', compensation.monthlyTarget + ' Activations'], ['80% Probation Threshold', pay.probationTarget + ' Activations'],
  ] : [
    ['Base Salary', inr(compensation.base)], ['Housing Allowance', inr(compensation.housing)],
    ['Other Allowances', inr(compensation.allowances)], ['Monthly Gross', inr(pay.monthlyFixed)],
  ];
  return <section ref={card} tabIndex={-1} className="panel employee-profile-card" aria-labelledby="employee-profile-name">
    <header><div><span className="employee-profile-code">{employee.code}</span><h2 id="employee-profile-name">{employee.name}</h2>
      <p>{employee.title} · {employee.project}</p></div>
      <button className="icon-button" aria-label="Close employee profile" onClick={onClose}><X size={18}/></button>
    </header>
    <section className="employee-profile-history employee-record-disclosure" aria-labelledby="employee-history-heading">
      <h3 className="employee-history-heading" id="employee-history-heading"><History size={17} aria-hidden="true"/>History &amp; issued documents</h3>
      <div className="employee-record-disclosure-body">
        {error ? <p className="error" role="alert">{error}</p>
          : !archive ? <p role="status">Loading issued documents…</p>
          : <EmployeeIssuedDocuments archive={archive} onOpenOffer={onOpen} onOpenDocument={onOpenArchive}/>}
        <EmployeeHistory user={user} employee={employee}/>
      </div>
    </section>
    <div className="employee-profile-body"><dl className="employee-profile-details">{details.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>
    )}</dl>
    <div className="employee-profile-sidebar">
    <section className="employee-profile-pay" aria-label="Salary / Compensation Layout">
      <h3>{employee.engagementPay ? engagementPayLabels[employee.engagementPay.model] : targetBased ? 'Target-Based Pay' : 'On-Roll Pay'}</h3>
      {employee.engagementPay ? <strong>{engagementAmount(employee.engagementPay)}</strong>
        : <div className="employee-profile-breakdown"><dl>{amounts.map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        )}</dl>
        {targetBased && <p>During the first month, 80% of target earns full base salary and 100% also earns the incentive. Below 80%, pay is prorated.</p>}</div>}

    </section>
    {managePortal && <EmployeeAccess user={user} employee={employee}/>}
    </div></div>
    <div className="employee-profile-actions">
      <button className="button" onClick={onEdit}><Pencil size={16}/> Edit Details</button>
      {onDelete && <button className="button delete-action" onClick={onDelete}><Trash2 size={16}/> Delete</button>}
    </div>

  </section>;
}

function DocumentViewer({ offer, staff, pdf, busy, error, previewOnly, onClose, onAction, onDiscardDraft, onRevision }: {
  offer: Offer; staff: Staff; pdf: PdfPreviewSource | null; busy: boolean; error: string; previewOnly: boolean; onClose: () => void; onAction: (name: OfferAction) => void; onDiscardDraft: () => void; onRevision: (action: RevisionAction, reason: string) => void;
}) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  useEffect(() => { if (dialog && !dialog.open) dialog.showModal(); }, [dialog]);
  const action = documentPrimaryAction(offer.state, staff.role);
  const labels = {
    submit: 'Submit for approval',
    issue: offer.state === 'issuing' ? 'Retry issuance' : 'Issue offer',
    'approve-and-issue': 'Approve & issue',
    approve: 'Approve offer',
  };
  return <dialog ref={setDialog} className={previewOnly ? 'viewer document-viewer offer-viewer full-pdf-viewer' : 'viewer document-viewer offer-viewer'} aria-labelledby="offer-preview-title" onClose={onClose} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="panel-title"><div><h2 id="offer-preview-title">Offer letter · {offer.employee.name}</h2><p>{offer.localReference ? 'Sample' : offer.state === 'issued' ? documentStatus(offer) : offerStatus[offer.state]} · Version {offer.version ?? 1} · {displayDate(offer.letterDate)}</p></div><button className="icon-button" aria-label="Close document" onClick={onClose}><X size={20}/></button></header>
    {error && <p className="error" role="alert">{isModuleLoadError(error) ? <>
      The PDF viewer could not load. Refresh the dashboard, then open this offer again.{' '}
      <button type="button" className="text-link" onClick={refreshPortal}>Refresh dashboard</button>
    </> : error}</p>}
    {(pdf || !error) && <DocumentPdfPreview pdf={pdf} previewOnly={previewOnly} fitWidth
      title={offer.state === 'issued' ? 'Issued PDF' : 'Draft PDF preview'}/>}
    {(offer.voidReason || offer.revisionReason) && <p className="detail-alert">{offer.voidReason ? 'Void reason' : 'Revision reason'} · {offer.voidReason ?? offer.revisionReason}</p>}
    {pdf && <div className="viewer-bar">
      {!previewOnly && !offer.localReference && staff.role === 'admin' && offer.state === 'draft' && <div className="record-actions">
        <button type="button" className="button" disabled={busy} onClick={onDiscardDraft}>Discard</button>
      </div>}
      {!previewOnly && !offer.localReference && (offer.state === 'issued' || offer.state === 'review') && staff.role === 'admin' && <DocumentRevision record={offer} busy={busy} onSubmit={onRevision}/>}
      <footer className="viewer-footer">
        {previewOnly && <a className="button" href={pdf.url} target="_blank" rel="noopener">Open PDF in new tab</a>}
        <a className="button" href={pdf.url} download={`AH-Offer-${offer.employee.code}-${offer.id.slice(0, 8)}.pdf`}>Download PDF</a>
        {!previewOnly && !offer.localReference && action && <button className="button primary" disabled={busy} onClick={() => onAction(action)}>
          {busy && action !== 'submit' ? 'Issuing…' : labels[action]}
        </button>}
      </footer>
    </div>}
  </dialog>;
}

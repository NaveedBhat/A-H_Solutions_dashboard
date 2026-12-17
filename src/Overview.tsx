import { useState } from 'react';
import type { ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { ArrowUpRight, BriefcaseBusiness, CalendarCheck, ChartNoAxesCombined, ChevronDown, ChevronRight, CircleCheck, ClipboardList, KeyRound, Landmark, Plus, ScrollText, FileBadge2, FileSignature, FileText, Receipt, ShieldCheck, Users, type LucideIcon } from 'lucide-react';
import { businessDate, formatMoney, type Offer, type Staff } from '../shared/domain';
import { canReadModule, type ModuleKey, type ModuleRecord } from '../shared/modules';
import { moduleCatalog } from './moduleCatalog';
import { TodayOperations } from './TodayOperations';
import { SystemPanel } from './SystemPanel';
import { FullReportButton } from './ReportButton';
import { fullReportKeys } from './reports';
import { Empty, SkeletonList, shortDate, useLoad } from './ui';

export type RecentDocument = { id: string; module: 'offers' | ModuleRecord['module']; title: string; issuedAt: string };
type Queue = { module: string; title: string; count: number; states: string[] };
type Counts = { employees?: number | null; projects?: number | null; issuedThisMonth?: number };

const queueIcon: Record<string, LucideIcon> = {
  offers: FileText,
  attendance: CalendarCheck, payslips: Receipt, reports: ClipboardList, performance: ChartNoAxesCombined, agreements: FileSignature, experience: FileBadge2,
};
const documentIcon: Record<string, LucideIcon> = { offers: FileText, agreements: FileSignature, payslips: Receipt, experience: FileBadge2 };
const overviewGroups: { title: string; links: { key: ModuleKey | 'letterhead' | 'deployed-employees'; label: string; icon: LucideIcon }[] }[] = [
  { title: 'Operations', links: [
    { key: 'attendance', label: 'Daily attendance', icon: CalendarCheck },
    { key: 'reports', label: 'Jio Fiber & GPay reports', icon: ClipboardList },
    { key: 'performance', label: 'Performance tracking', icon: ChartNoAxesCombined },
    { key: 'projects', label: 'Projects', icon: BriefcaseBusiness },
    { key: 'government', label: 'Government projects', icon: Landmark },
    { key: 'deployed-employees', label: 'Deployed employees', icon: Users },
    { key: 'credentials', label: 'TL / ASM credentials', icon: KeyRound },
  ] },
  { title: 'Documents & pay', links: [
    { key: 'agreements', label: 'Agreements', icon: FileSignature },
    { key: 'payslips', label: 'Payslips', icon: Receipt },
    { key: 'experience', label: 'Experience letters', icon: FileBadge2 },
    { key: 'letterhead', label: 'Official letterhead', icon: ScrollText },
    { key: 'field-survey', label: 'Field Election Survey Letter', icon: FileText },
    { key: 'political-survey-telecaller', label: 'Political Survey Telecaller', icon: FileText },
  ] },
];


const today = () => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date());

function Tile({ icon: Icon, label, value, href, tone }: { icon: LucideIcon; label: string; value?: ReactNode; href?: string; tone?: 'alert' }) {
  const body = <>
    <span className="ov-kpi-label"><Icon size={14} aria-hidden="true"/>{label}</span>
    {value !== undefined && <span className="ov-kpi-value">{value}</span>}
    {href && <ArrowUpRight className="ov-kpi-go" size={14} aria-hidden="true"/>}
  </>;
  const className = 'ov-kpi' + (tone ? ' ' + tone : '');
  return href ? <a className={className} href={href}>{body}</a> : <div className={className}>{body}</div>;
}
const Figure = ({ value }: { value: number | null | undefined }) => value === undefined ? <span className="skeleton tile-skeleton" aria-label="Loading"/> : <>{value ?? '–'}</>;

type PayrollSummary = { state: 'open' | 'locked'; pending: number; issued: number; net: number };

function PayrollSnapshot({ user }: { user: User }) {
  const period = businessDate().slice(0, 7);
  const month = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(period + '-01T00:00:00Z'));
  const payroll = useLoad<PayrollSummary>(user, '/payroll-runs/' + period);
  const run = payroll.data;
  return <section className="panel overview-payroll" aria-labelledby="overview-payroll-title">
    <header className="panel-title">
      <div className="overview-payroll-heading">
        <Receipt size={18} aria-hidden="true"/>
        <h2 id="overview-payroll-title">Payroll snapshot</h2>
      </div>
      <a className="button small" href="#payslips">View payslips <ArrowUpRight size={13} aria-hidden="true"/></a>
    </header>
    {payroll.error ? <p className="empty" role="alert">Payroll snapshot is unavailable.</p> :
      <dl className="overview-payroll-metrics">
        <div><dt>Payroll period</dt><dd>{month} {run && <span className="status">{run.state === 'locked' ? 'Locked' : 'Open'}</span>}</dd></div>
        <div><dt><a className="text-link" href="#payslips?states=draft%2Creview">Awaiting approval</a></dt><dd><Figure value={run?.pending}/></dd></div>
        <div><dt>Payslips issued</dt><dd><Figure value={run?.issued}/></dd></div>
        <div><dt>Net payroll</dt><dd>{run ? '₹' + formatMoney(run.net) : <Figure value={undefined}/>}</dd></div>
      </dl>}
  </section>;
}

/** The landing screen: who you are, what needs doing, and what was done lately. Every block loads on its own, side by side. */
export function Overview({ user, staff, soon, offersInReview, offersLoading, onView, onNavigate }: {
  user: User; staff: Staff; soon: readonly string[]; offersInReview: Offer[]; offersLoading: boolean; onView: (record: RecentDocument) => void; onNavigate: (hash: string) => void;
}) {
  const people = staff.role === 'admin' || staff.role === 'hr';
  const hidden = (key: string) => soon.includes(key);
  const counts = useLoad<Counts>(user, '/overview');
  const queues = useLoad<Queue[]>(user, '/oversight');
  const recent = useLoad<RecentDocument[]>(user, '/recent-documents');
  const [showAllRecent, setShowAllRecent] = useState(false);
  const showPayroll = !hidden('payslips') && canReadModule('payslips', staff.role, staff.uid);
  const offerQueue = people && !hidden('offers') ? offersInReview.length : 0;
  const workload = [
    ...(offerQueue ? [{ module: 'offers', title: 'Offer letters', count: offerQueue, href: '#offers?queue=review' }] : []),
    ...(queues.data ?? []).filter(queue => queue.count > 0).map(queue => ({
      ...queue, href: '#' + queue.module + '?states=' + encodeURIComponent(queue.states.join(',')),
    })),
  ].sort((a, b) => b.count - a.count);
  const waiting = queues.data ? workload.reduce((sum, queue) => sum + queue.count, 0) : undefined;
  const ready = !offersLoading && waiting !== undefined;

  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()));
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const quickGroups = overviewGroups.map(group => ({ title: group.title, links: group.links.filter(link => !hidden(link.key) &&
    (link.key === 'letterhead' || link.key === 'deployed-employees' ? staff.role === 'admin' : canReadModule(link.key, staff.role, staff.uid))) })).filter(group => group.links.length);
  const quick = quickGroups.length > 0 && <section className="panel ov-quick" aria-label="Quick access">
    <header className="panel-title"><h2>Quick access</h2></header>
    <div className="ov-quick-body">
      {quickGroups.map(group => <div className="ov-quick-group" key={group.title}>
        <h3>{group.title}</h3>
        <ul>
          {group.links.map(({ key, label, icon: Icon }) => <li key={key}><a href={'#' + key}>
            <Icon size={15} aria-hidden="true"/><span>{label}</span><ArrowUpRight className="ov-quick-go" size={13} aria-hidden="true"/>
          </a></li>)}
        </ul>
      </div>)}
    </div>
  </section>;

  return <div className="overview ov">
    <header className="ov-head">
      <div className="ov-head-copy">
        <p className="ov-date">{today()}</p>
        <h1>{greeting}, <span>{staff.displayName}</span></h1>
        {staff.role !== 'field' && ready && <p className={'ov-status' + (waiting ? '' : ' clear')} role="status">
          <span className="ov-dot" aria-hidden="true"/>
          {waiting ? `${waiting} ${waiting === 1 ? 'item needs' : 'items need'} your attention` : 'Everything is up to date'}
        </p>}
      </div>
      {people && (!hidden('employees') || !hidden('offers')) && <div className="ov-actions">
        {!hidden('employees') && <button className="button primary" onClick={() => onNavigate('#employees?new=1')}><Plus size={15}/> Add employee</button>}
        {!hidden('offers') && <button className="button" onClick={() => onNavigate('#offers?new=1')}><FileText size={15}/> New offer letter</button>}
      </div>}
    </header>

    {staff.role !== 'field' && <div className={'ov-kpis' + (people ? '' : ' two')}>
        <Tile icon={ClipboardList} label="Awaiting action" tone={ready && waiting ? 'alert' : undefined}
          value={<Figure value={queues.error ? null : ready ? waiting : undefined}/>}/>
        {people && !hidden('employees') && <Tile icon={Users} label="Employees" value={<Figure value={counts.error ? null : counts.data?.employees}/>} href="#employees"/>}
        <Tile icon={FileText} label="Issued this month" value={<Figure value={counts.error ? null : counts.data?.issuedThisMonth}/>}/>
        {people && !hidden('projects') && <Tile icon={BriefcaseBusiness} label="Projects" value={<Figure value={counts.error ? null : counts.data?.projects}/>} href="#projects"/>}
      </div>}

    <TodayOperations user={user}/>
    {showPayroll && <PayrollSnapshot user={user}/>}

    {staff.role !== 'field' && <div className="ov-main">
      <section className="panel overview-attention">
        <header className="panel-title"><h2>Needs attention</h2>
          {ready && <span className="overview-pending-total">{waiting} pending</span>}
        </header>
        {queues.error ? <p className="empty" role="alert">{queues.error}</p>
          : !ready ? <SkeletonList rows={3} label="Loading what needs attention"/>
            : waiting === 0 ? <Empty icon={CircleCheck} title="You're all caught up" hint="Nothing is waiting for review, approval or issue."/>
              : <ul className="queue overview-workload">
                {workload.map(queue => {
                  const Icon = queueIcon[queue.module] ?? FileText;
                  return <li key={queue.module}><a className="row-link" href={queue.href}>
                    <span className="row-icon" aria-hidden="true"><Icon size={16}/></span>
                    <span className="row-main"><strong>{queue.title}</strong>
                      <span className="overview-workload-track" aria-hidden="true"><span style={{ width: (queue.count / (waiting || 1) * 100) + '%' }}/></span>
                    </span>
                    <span className="count">{queue.count}</span><ChevronRight size={15} className="row-arrow" aria-hidden="true"/>
                  </a></li>;
                })}
              </ul>}
      </section>

      <div className="ov-side">
        <section className="panel overview-recent">
          <header className="panel-title"><h2>Recently issued</h2></header>
          {recent.error ? <p className="empty" role="alert">{recent.error}</p>
            : !recent.data ? <SkeletonList rows={4} label="Loading recent documents"/>
              : recent.data.length === 0 ? <Empty icon={FileText} title="Nothing issued yet" hint="Documents appear here once they are issued."/>
                : <ul className="queue">{recent.data.slice(0, showAllRecent ? recent.data.length : 4).map(item => { const Icon = documentIcon[item.module] ?? FileText; return <li key={item.id}>
                  <div className="row-link static">
                    <span className="row-icon" aria-hidden="true"><Icon size={16}/></span>
                    <span className="row-main"><strong>{item.title}</strong><span>{item.module === 'offers' ? 'Offer letter' : moduleCatalog[item.module].title} · {shortDate(item.issuedAt)}</span></span>
                    <button type="button" className="button small overview-document-view" onClick={() => onView(item)}>View <ArrowUpRight size={12} aria-hidden="true"/></button></div></li>; })}</ul>}
          {recent.data && recent.data.length > 4 && <div className="overview-recent-control">
            <button className="button small" type="button" aria-expanded={showAllRecent} onClick={() => setShowAllRecent(value => !value)}>
              {showAllRecent ? 'Show fewer documents' : 'Show more documents'}
            </button>
          </div>}
        </section>
      </div>
    </div>}

    {quick}

    {staff.role === 'admin' && <details className="overview-system">
      <summary><ShieldCheck size={17} aria-hidden="true"/> <span>System administration</span><ChevronDown size={16} aria-hidden="true"/></summary>
      <SystemPanel user={user}/>
    </details>}

    {fullReportKeys(staff, soon).length > 0 && <section className="panel ov-report-panel" aria-labelledby="ov-report-title">
      <div className="ov-report-copy">
        <h2 id="ov-report-title">Full report</h2>
        <p>One ZIP file with a CSV for every page you can see, plus a README. It holds personal and payroll data, so keep it somewhere safe.</p>
      </div>
      <FullReportButton user={user} staff={staff} held={soon}/>
    </section>}
  </div>;
}

import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, Clock3, LayoutGrid, LogOut, UserRound } from 'lucide-react';
import type { EmployeeAttendance, EmployeeAttendanceDay, EmployeePortalSession } from '../shared/employeePortal';
import { api } from './client';
import { attendanceWorkLocations, type AttendanceWorkLocation } from '../shared/modules';

const pages = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'attendance', label: 'Attendance', icon: CalendarDays },
  { id: 'profile', label: 'My profile', icon: UserRound },
] as const;
type Page = typeof pages[number]['id'];
const readPage = (): Page => pages.find(page => '#' + page.id === window.location.hash)?.id ?? 'overview';
const localDate = (value: string) => new Date(value + 'T00:00:00Z');
const dateLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-IN', { ...options, timeZone: 'UTC' }).format(localDate(date));
const monthLabel = (month: string) => dateLabel(month + '-01', { month: 'long', year: 'numeric' });
const fullDate = (date: string) => dateLabel(date, { weekday: 'long', day: 'numeric', month: 'long' });
const duration = (minutes?: number) => minutes === undefined ? '—' : Math.floor(minutes / 60) + 'h ' + String(minutes % 60).padStart(2, '0') + 'm';
const dayTone = (day?: EmployeeAttendanceDay) => day?.open ? 'open' : day?.status.toLowerCase().replace(' ', '-') ?? 'empty';
function shiftMonth(month: string, step: number) {
  const date = localDate(month + '-01');
  date.setUTCMonth(date.getUTCMonth() + step);
  return date.toISOString().slice(0, 7);
}

export function EmployeeWorkspace({ user, profile, onSignOut }: {
  user: User; profile: EmployeePortalSession; onSignOut: () => Promise<void>;
}) {
  const [page, setPage] = useState<Page>(readPage);
  const [month, setMonth] = useState('');
  const [data, setData] = useState<EmployeeAttendance>();
  const [selectedDate, setSelectedDate] = useState('');
  const [version, refresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);
  const [workLocation, setWorkLocation] = useState<AttendanceWorkLocation | ''>('');
  const checkInDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const update = () => setPage(readPage());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(() => {
    let active = true;
    setError('');
    void api<EmployeeAttendance>(user, '/employee-portal/attendance' + (month ? '?month=' + month : ''))
      .then(result => { if (active) setData(result); })
      .catch((failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [user, month, version]);

  async function save(action: 'check-in' | 'check-out', location?: AttendanceWorkLocation) {
    setSaving(true);
    setActionError('');
    setNotice('');
    try {
      await api(user, '/employee-portal/attendance', { action, ...(location ? { workLocation: location } : {}) });
      if (action === 'check-in') checkInDialog.current?.close();
      setNotice(action === 'check-in' ? 'Check-in recorded.' : 'Check-out recorded.');
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : 'Attendance could not be saved.');
    } finally {
      refresh(value => value + 1);
      setSaving(false);
    }
  }

  const initials = profile.name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  const title = pages.find(item => item.id === page)!.label;
  const current = data?.current;
  const activeDate = data && (selectedDate.startsWith(data.month) ? selectedDate : data.today.startsWith(data.month) ? data.today : data.month + '-01');
  const activeDay = data?.days.find(day => day.date === activeDate);
  const pendingMonth = Boolean(month && data?.month !== month);
  const showCalendar = Boolean(data && !pendingMonth);
  const today = data?.today;
  return <div className="employee-workspace">
    <aside className="employee-rail">
      <div className="employee-brand"><img src="/brand/logo-mark.webp" width="38" height="38" alt=""/><div><strong>A&amp;H Solutions</strong><span>Employee portal</span></div></div>
      <nav aria-label="Employee workspace">{pages.map(({ id, label, icon: Icon }) =>
        <a key={id} href={'#' + id} aria-current={page === id ? 'page' : undefined}><Icon size={19}/><span>{label}</span></a>)}</nav>
      <div className="employee-rail-person"><span className="employee-avatar">{initials}</span><span><strong>{profile.name}</strong><small>{profile.code}</small></span></div>
    </aside>
    <div className="employee-workspace-main">
      <header className="employee-topbar">
        <div className="employee-crumb"><img src="/brand/logo-mark.webp" width="34" height="34" alt=""/><span>Employee portal</span><ChevronRight size={14}/><strong>{title}</strong></div>
        <button type="button" className="employee-signout" onClick={() => void onSignOut().catch(() => setActionError('Sign-out failed. Please try again.'))}><LogOut size={16}/> Sign out</button>
      </header>
      <main className="employee-content" id="employee-content">
        {page === 'overview' ? <section className="employee-hero">
          <div><p>{today ? fullDate(today) : 'Employee overview'}</p><h1>Welcome, {profile.name.split(/\s+/)[0]}</h1><span>{profile.title} <i/> {profile.department}</span></div>
          <div className="employee-hero-id"><span>Employee ID</span><strong>{profile.code}</strong></div>
        </section> : <header className="employee-page-heading"><h1>{title}</h1>{today && page === 'attendance' && <p>Company time · Asia/Kolkata</p>}</header>}
        {actionError && !checkInDialog.current?.open && <p className="employee-feedback error" role="alert">{actionError}</p>}
        {notice && page !== 'profile' && <p className="employee-feedback" role="status">{notice}</p>}
        {page === 'profile' ? <ProfileCard profile={profile} initials={initials} full/> : <>
          {error && <div className="employee-feedback" role="alert">{error} <button className="employee-text-action" onClick={() => refresh(value => value + 1)}>Retry</button></div>}
          <div className="employee-overview-grid">
            <section className="employee-panel employee-clock">
              <header><span className="employee-panel-icon"><Clock3 size={19}/></span><h2>Today’s attendance</h2></header>
              {!data ? <p className="employee-muted" role={error ? undefined : 'status'}>{error ? 'Attendance unavailable' : 'Loading attendance…'}</p> :
                <div className="employee-clock-body">
                  <p className={'employee-clock-state ' + (current?.open ? 'is-open' : '')}><span/>{current?.open ? 'Checked in' : current ? 'Attendance recorded' : 'No check-in recorded'}</p>
                  {current?.workLocation && <p className="employee-muted">Work location · {current.workLocation}</p>}
                  {current && current.date !== data.today && <p className="employee-muted">Shift started {fullDate(current.date)}</p>}
                  <div className="employee-clock-times">
                    <div><ArrowDownLeft size={16}/><span>Check-in</span><strong>{current?.checkIn ?? '—'}</strong></div>
                    <div><ArrowUpRight size={16}/><span>Check-out</span><strong>{current?.checkOut ?? '—'}</strong></div>
                    <div><Clock3 size={16}/><span>Time worked</span><strong>{duration(current?.minutes)}</strong></div>
                  </div>
                  {current?.open || (!current && data.assigned) ? <button className="employee-clock-action" disabled={saving || Boolean(error)}
                    onClick={() => {
                      if (current?.open) void save('check-out');
                      else {
                        setActionError('');
                        setWorkLocation('');
                        checkInDialog.current?.showModal();
                      }
                    }}>
                    {saving ? 'Saving…' : current?.open ? 'Check out' : 'Check in'} <ArrowRight size={17}/>
                  </button> : !current && <p className="employee-muted">Check-in requires an active employee profile and a project assignment.</p>}
                </div>}
            </section>
            {page === 'overview' ? <ProfileCard profile={profile} initials={initials}/> :
              <section className="employee-panel employee-summary">
                <header><span className="employee-panel-icon"><CalendarDays size={19}/></span><h2>Monthly summary</h2></header>
                {showCalendar && data ? <><p className="employee-muted">{monthLabel(data.month)}</p><dl>
                  <div><dt>Days recorded</dt><dd>{new Set(data.days.map(day => day.date)).size}</dd></div>
                  <div><dt>Pending review</dt><dd>{data.days.filter(day => day.review === 'Pending review').length}</dd></div>
                  <div><dt>Recorded time</dt><dd>{duration(data.days.reduce((total, day) => total + (day.minutes ?? 0), 0))}</dd></div>
                </dl></> : <p className="employee-muted">{error ? 'Summary unavailable' : 'Loading summary…'}</p>}
              </section>}
          </div>
          {data && <section className="employee-panel employee-calendar-panel" aria-busy={pendingMonth}>
            <header><span className="employee-panel-icon"><CalendarDays size={19}/></span><div><h2>Attendance calendar</h2><p>{monthLabel(month || data.month)}</p></div>
              <div className="employee-month-controls">
                <button aria-label="Previous month" disabled={pendingMonth} onClick={() => setMonth(shiftMonth(data.month, -1))}><ChevronLeft size={19}/></button>
                <button disabled={pendingMonth} onClick={() => { setMonth(data.today.slice(0, 7)); setSelectedDate(data.today); }}>Today</button>
                <button aria-label="Next month" disabled={pendingMonth || data.month >= data.today.slice(0, 7)} onClick={() => setMonth(shiftMonth(data.month, 1))}><ChevronRight size={19}/></button>
              </div>
            </header>
            {showCalendar && activeDate ? <div className="employee-calendar-layout">
              <Calendar data={data} selected={activeDate} select={setSelectedDate}/>
              <div className="employee-day-detail" aria-live="polite">
                <h3>{fullDate(activeDate)}</h3>
                {activeDay ? <><p className={'employee-day-status ' + dayTone(activeDay)}>{activeDay.open ? 'Checked in' : activeDay.status} · {activeDay.review}</p>
                  <dl><div><dt>Check-in</dt><dd>{activeDay.checkIn ?? '—'}</dd></div><div><dt>Check-out</dt><dd>{activeDay.checkOut ?? '—'}{activeDay.checkOutDate && activeDay.checkOutDate !== activeDay.date ? ' · ' + fullDate(activeDay.checkOutDate) : ''}</dd></div>
                    <div><dt>Time worked</dt><dd>{duration(activeDay.minutes)}</dd></div>
                    {activeDay.workLocation && <div><dt>Work location</dt><dd>{activeDay.workLocation}</dd></div>}</dl></> : <p className="employee-muted">No attendance recorded for this day.</p>}
              </div>
            </div> : <p className="employee-muted">{error ? 'Calendar unavailable' : 'Loading calendar…'}</p>}
          </section>}
        </>}
        <dialog ref={checkInDialog} className="employee-checkin-dialog" aria-labelledby="employee-checkin-title"
          onCancel={event => { if (saving) event.preventDefault(); }} onClose={() => setActionError('')}>
          <form onSubmit={event => {
            event.preventDefault();
            if (workLocation && !saving) void save('check-in', workLocation);
          }}>
            <h2 id="employee-checkin-title">Check in</h2>
            <label>Where are you working?
              <select value={workLocation} onChange={event => setWorkLocation(event.target.value as AttendanceWorkLocation | '')}
                required disabled={saving}>
                <option value="" disabled>Select work location</option>
                {attendanceWorkLocations.map(location => <option key={location}>{location}</option>)}
              </select>
            </label>
            {actionError && <p className="employee-feedback error" role="alert">{actionError}</p>}
            <div className="employee-checkin-actions">
              <button className="button" type="button" disabled={saving} onClick={() => checkInDialog.current?.close()}>Cancel</button>
              <button className="button primary" type="submit" disabled={!workLocation || saving}>{saving ? 'Saving…' : 'Confirm check-in'}</button>
            </div>
          </form>
        </dialog>
      </main>
    </div>
  </div>;
}

function ProfileCard({ profile, initials, full = false }: { profile: EmployeePortalSession; initials: string; full?: boolean }) {
  return <section className="employee-panel employee-profile-panel">
    <header><span className="employee-avatar">{initials}</span><div><h2>{profile.name}</h2><p>{profile.title}</p></div></header>
    <dl>
      <div><dt>Department</dt><dd>{profile.department}</dd></div>
      <div><dt>Reporting manager</dt><dd>{profile.manager}</dd></div>
      <div><dt>Assigned project</dt><dd>{profile.project}</dd></div>
      {full && <><div><dt>Employee ID</dt><dd>{profile.code}</dd></div><div><dt>Employment status</dt><dd>{profile.status}</dd></div>
        <div><dt>Location</dt><dd>{profile.location}</dd></div><div><dt>Joining date</dt><dd>{dateLabel(profile.joiningDate, { dateStyle: 'medium' })}</dd></div></>}
    </dl>
    {!full && <a href="#profile" className="employee-text-action">View profile <ArrowUpRight size={15}/></a>}
  </section>;
}

function Calendar({ data, selected, select }: { data: EmployeeAttendance; selected: string; select: (date: string) => void }) {
  const first = localDate(data.month + '-01');
  const offset = (first.getUTCDay() + 6) % 7;
  const lastDay = new Date(localDate(shiftMonth(data.month, 1) + '-01').getTime() - 86_400_000).getUTCDate();
  const byDate = new Map(data.days.map(day => [day.date, day]));
  return <div className="employee-calendar">
    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <span className="employee-weekday" key={day}>{day}</span>)}
    {Array.from({ length: offset }, (_, index) => <span key={'empty-' + index} aria-hidden="true"/>)}
    {Array.from({ length: lastDay }, (_, index) => {
      const date = data.month + '-' + String(index + 1).padStart(2, '0');
      const day = byDate.get(date);
      return <button key={date} type="button" className={'employee-calendar-day ' + dayTone(day)}
        aria-pressed={date === selected} aria-current={date === data.today ? 'date' : undefined}
        aria-label={fullDate(date) + (day ? ', ' + (day.open ? 'checked in' : day.status) : '')} onClick={() => select(date)}>
        <span>{index + 1}</span>{day && <i aria-hidden="true"/>}
      </button>;
    })}
  </div>;
}

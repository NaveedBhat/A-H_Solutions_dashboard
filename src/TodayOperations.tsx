import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowUpRight, CalendarCheck, Clock3, MapPin, Wifi } from 'lucide-react';
import { showGooglePayRevisitReports } from '../shared/modules';
import { api } from './client';

const refreshInterval = 30_000;

type Operations = {
  date: string; attendance: boolean; reports: boolean;
  checkedIn: number; openShifts: number; activations: number; visits: number;
  people: { name: string; time: string; date: string; project: string }[];
};

export function TodayOperations({ user }: { user: User }) {
  const [state, setState] = useState<{ data?: Operations; error?: string }>({});
  useEffect(() => {
    let active = true;
    let loading = false;
    let nextRefresh = 0;
    let timer: number | undefined;
    async function refresh() {
      window.clearTimeout(timer);
      if (!active || document.hidden || loading) return;
      const now = performance.now();
      if (now < nextRefresh) {
        timer = window.setTimeout(refresh, nextRefresh - now);
        return;
      }
      loading = true;
      nextRefresh = now + refreshInterval;
      try {
        const data = await api<Operations>(user, '/today-operations');
        if (active) setState({ data });
      } catch {
        if (active) setState(previous => ({ ...previous, error: 'Could not refresh operations counts.' }));
      } finally {
        loading = false;
        if (active && !document.hidden) {
          timer = window.setTimeout(refresh, Math.max(0, nextRefresh - performance.now()));
        }
      }
    }
    void refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => { active = false; window.clearTimeout(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [user]);

  const { data, error } = state;
  if (data && !data.attendance && !data.reports) return null;
  const metrics = data ? [
    ...(data.attendance ? [
      { label: 'Checked in today', value: data.checkedIn, icon: CalendarCheck, href: '#attendance' },
      { label: 'Open shifts', value: data.openShifts, icon: Clock3, href: '#attendance' },
    ] : []),
    ...(data.reports ? [
      { label: 'JioFiber activations', value: data.activations, icon: Wifi, href: '#reports' },
      ...(showGooglePayRevisitReports ? [{ label: 'GPay visits', value: data.visits, icon: MapPin, href: '#reports' }] : []),
    ] : []),
  ] : [];

  return <section className="panel today-operations" aria-labelledby="today-operations-heading">
    <header className="panel-title"><h2 id="today-operations-heading">Today’s operations</h2>
      {data && <span className="today-live"><i aria-hidden="true"/>Refreshes every 30s</span>}</header>
    {error && <p role="status" className="today-operations-note">{error}{data ? ' Showing the last available counts.' : ''}</p>}
    {!data && !error && <p role="status" className="today-operations-note">Loading operations…</p>}
    {!!metrics.length && <div className="today-operations-grid">
      {metrics.map(({ label, value, icon: Icon, href }) => <a href={href} key={label}>
        <Icon size={17} aria-hidden="true"/><strong>{value.toLocaleString('en-IN')}</strong><span>{label}</span>
      </a>)}
    </div>}
    {data?.attendance && <div className="today-operations-people">
      <h3>Currently checked in</h3>
      {data.people.length ? <ul>{data.people.map(({ name, time, date, project }, index) =>
        <li key={index}><strong>{name}</strong><span>{project} · {time}{date !== data.date ? ' · ' + date : ''}</span></li>)}</ul>
        : <p>No open shifts.</p>}
      {data.openShifts > data.people.length && <a href="#attendance">View attendance <ArrowUpRight size={14} aria-hidden="true"/></a>}
    </div>}
  </section>;
}

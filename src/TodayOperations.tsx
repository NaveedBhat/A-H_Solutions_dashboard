import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowUpRight, CalendarCheck, Clock3, MapPin, Wifi } from 'lucide-react';
import { api } from './client';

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
    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        const data = await api<Operations>(user, '/today-operations');
        if (active) setState({ data });
      } catch {
        if (active) setState(previous => ({ ...previous, error: 'Could not refresh operations counts.' }));
      } finally { loading = false; }
    }
    void refresh();
    const interval = window.setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    window.addEventListener('focus', refresh);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener('focus', refresh); };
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
      { label: 'GPay visits', value: data.visits, icon: MapPin, href: '#reports' },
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

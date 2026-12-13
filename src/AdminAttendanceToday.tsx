import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { CalendarCheck, ChevronDown, ClipboardCheck, Clock3, LogOut, UserRoundX } from 'lucide-react';
import { useLoad } from './ui';

type Today = {
  checkedIn: number;
  checkedOut: number;
  onLeave: number;
  needsReview: number;
  missingLabel: string;
  missing: { id: string; name: string; code: string; project: string }[];
};

export function AdminAttendanceToday({ user, revision }: { user: User; revision: number }) {
  const [showMissing, setShowMissing] = useState(false);
  const missingListId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const { data, error } = useLoad<Today>(user, '/modules/attendance/today?refresh=' + revision);
  const scrollable = (data?.missing.length ?? 0) > 6;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!showMissing || !scrollable || !list) return;
    const rows = Array.from(list.children).slice(0, 6);
    function sizeList() {
      if (list) list.style.maxHeight = list.clientTop + Math.ceil(rows.reduce((height, row) =>
        height + row.getBoundingClientRect().height, 0)) + 'px';
    }
    sizeList();
    const observer = new ResizeObserver(sizeList);
    rows.forEach(row => observer.observe(row));
    return () => { observer.disconnect(); list.style.removeProperty('max-height'); };
  }, [data, scrollable, showMissing]);

  if (error) return <p className="error" role="alert">Today’s attendance summary could not load.</p>;
  if (!data) return <p role="status">Loading today’s attendance…</p>;
  const metrics = [
    { label: 'Checked in', count: data.checkedIn, icon: Clock3 },
    { label: 'Checked out', count: data.checkedOut, icon: LogOut },
    { label: data.missingLabel, count: data.missing.length, icon: UserRoundX },
    { label: 'On leave', count: data.onLeave, icon: CalendarCheck },
    { label: 'Needs review', count: data.needsReview, icon: ClipboardCheck },
  ];
  return <section className="admin-attendance-today" aria-label="Today’s attendance summary">
    <dl>{metrics.map(({ label, count, icon: Icon }) => <div key={label}
      className={label === data.missingLabel ? 'attendance-missing-metric' : undefined}>
      <dt><Icon size={16} aria-hidden="true"/> {label}</dt><dd>{count}</dd>
      {label === data.missingLabel && count > 0 && <button type="button" className="attendance-missing-mobile-toggle"
        aria-label={label + ' · ' + count + ' employees'} aria-expanded={showMissing} aria-controls={missingListId}
        onClick={() => setShowMissing(open => !open)}><ChevronDown size={15} aria-hidden="true"/></button>}
    </div>)}</dl>
    {data.missing.length > 0 && <div className="panel attendance-missing" data-open={showMissing}>
      <button type="button" className="attendance-missing-desktop-toggle" aria-expanded={showMissing} aria-controls={missingListId}
        onClick={() => setShowMissing(open => !open)}>
        <span className="attendance-missing-icon"><UserRoundX size={18} aria-hidden="true"/></span>
        <strong>{data.missingLabel}</strong>
        <span className="attendance-missing-count">{data.missing.length}<span className="sr-only"> employees</span></span>
        <ChevronDown className="attendance-missing-chevron" size={17} aria-hidden="true"/>
      </button>
      <ul ref={listRef} id={missingListId} hidden={!showMissing} tabIndex={scrollable ? 0 : undefined} aria-label={data.missingLabel}>
        {data.missing.map(({ id, name, code, project }) => <li key={id}>
          <div className="attendance-missing-person"><strong>{name}</strong><small>{code}</small></div>
          <span className="attendance-missing-project">{project || 'Unassigned'}</span>
        </li>)}
      </ul>
    </div>}
  </section>;
}

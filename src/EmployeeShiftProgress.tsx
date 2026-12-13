import { CalendarClock, Sunrise, Sunset } from 'lucide-react';
import type { CSSProperties } from 'react';
import { formatEmployeeTime } from './employeeTime';
import { employeeUnpaidBreakMinutes, type EmployeeAttendanceDay, type OfficeHours } from '../shared/employeePortal';
import { attendanceElapsedMinutes } from '../shared/modules';

const timeMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const elapsedText = (minutes: number) => Math.floor(minutes / 60) + 'h ' + String(minutes % 60).padStart(2, '0') + 'm';

export function EmployeeShiftProgress({ schedule, date, time }: { schedule: OfficeHours | null; date: string; time: string }) {
  const day = new Date(date + 'T00:00:00Z').getUTCDay();
  if (!schedule || !schedule.weekdays.includes(day)) {
    return <p className="employee-muted">{schedule ? 'No office hours scheduled today.' : 'Office hours have not been configured.'}</p>;
  }
  const start = timeMinutes(schedule.start);
  const end = timeMinutes(schedule.end);
  const span = end - start;
  const elapsed = Math.max(0, Math.min(span, timeMinutes(time) - start));
  const percent = Math.round(elapsed / span * 100);
  const status = elapsed === span ? 'Office hours ended' : timeMinutes(time) < start ? 'Before office hours' : 'Office hours in progress';
  return <section className="employee-shift-progress" aria-label="Scheduled office hours">
    <div className="employee-shift-overview">
      <div className="employee-shift-description">
        <h3><CalendarClock size={17} aria-hidden="true"/> Office hours <span className="employee-shift-zone">IST</span></h3>
        <p className="employee-shift-phase">{status}</p>
        <p className="employee-shift-elapsed"><strong>{elapsedText(elapsed)}</strong> of {elapsedText(span)} elapsed</p>
      </div>
      <div className="employee-shift-dial" style={{ '--shift-angle': elapsed / span + 'turn' } as CSSProperties}
        role="progressbar" aria-label="Scheduled office hours elapsed" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={percent} aria-valuetext={elapsedText(elapsed) + ' of ' + elapsedText(span) + ' elapsed'}>
        <span aria-hidden="true">{percent}%</span>
      </div>
    </div>
    <dl className="employee-shift-axis">
      <div><dt><Sunrise size={17} aria-hidden="true"/>Start</dt><dd>{formatEmployeeTime(schedule.start)}</dd></div>
      <div><dt><Sunset size={17} aria-hidden="true"/>End</dt><dd>{formatEmployeeTime(schedule.end)}</dd></div>
    </dl>
  </section>;
}

export function liveWorkedMinutes(shift: EmployeeAttendanceDay, date: string, time: string, at: number) {
  const elapsed = attendanceElapsedMinutes({ ...shift, checkOutDate: date, checkOut: time });
  return elapsed === undefined ? undefined : Math.max(0, elapsed - employeeUnpaidBreakMinutes(shift, at));
}

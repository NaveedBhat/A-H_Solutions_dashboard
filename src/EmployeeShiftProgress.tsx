import type { EmployeeAttendanceDay, OfficeHours } from '../shared/employeePortal';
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
  return <section className="employee-shift-progress" aria-label="Scheduled office hours">
    <header><div><h3>Office hours</h3><p>{elapsedText(elapsed)} of {elapsedText(span)} elapsed</p></div><strong>{percent}%</strong></header>
    <div className="employee-shift-track" role="progressbar" aria-label="Scheduled office hours elapsed"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span style={{ width: percent + '%' }}/>
    </div>
    <div className="employee-shift-axis"><span>{schedule.start}</span><span>IST</span><span>{schedule.end}</span></div>
  </section>;
}

export function liveWorkedMinutes(shift: EmployeeAttendanceDay, date: string, time: string) {
  const elapsed = attendanceElapsedMinutes({ ...shift, checkOutDate: date, checkOut: time });
  return elapsed === undefined ? undefined : Math.max(0, elapsed - (shift.unpaidBreakMinutes ?? 0));
}

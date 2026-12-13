import { formatEmployeeTime } from './employeeTime';
import { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, MapPin } from 'lucide-react';
import { employeeUnpaidBreakMinutes, type EmployeeAttendanceDay } from '../shared/employeePortal';
import { businessDate } from '../shared/domain';
import { attendanceElapsedMinutes } from '../shared/modules';

type ClockSample = { serverTime: number; receivedAt: number };
const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const dayFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: 'short', day: 'numeric',
});
const workedTime = (minutes: number) => Math.floor(minutes / 60) + 'h ' + String(minutes % 60).padStart(2, '0') + 'm';

export function EmployeeCheckoutSummary({ shift, clockSample }: {
  shift: EmployeeAttendanceDay; clockSample?: ClockSample;
}) {
  const [elapsed, setElapsed] = useState(() => performance.now());
  useEffect(() => {
    const update = () => setElapsed(performance.now());
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const now = new Date(clockSample && Number.isFinite(clockSample.serverTime)
    ? clockSample.serverTime + Math.max(0, elapsed - clockSample.receivedAt)
    : Date.now());
  const checkOut = timeFormatter.format(now);
  const checkOutDate = businessDate(now);
  const minutes = attendanceElapsedMinutes({ ...shift, checkOut, checkOutDate });
  const breakMinutes = Math.min(employeeUnpaidBreakMinutes(shift, now.getTime()), Math.floor(minutes ?? 0));
  const total = minutes === undefined ? undefined : Math.max(0, minutes - breakMinutes);
  const overnight = shift.date !== checkOutDate;

  return <section className="employee-checkout-summary" aria-label="Current shift summary">
    <div className="employee-checkout-time">
      <div className="employee-checkout-ring" aria-hidden="true"/>
      <div className="employee-checkout-duration">
        <strong>{total === undefined ? '—' : workedTime(total)}</strong>
        <span>Worked so far</span>
      </div>
    </div>
    <dl className="employee-checkout-details">
      <div><dt><ArrowDownLeft size={15} aria-hidden="true"/> Checked in</dt>
        <dd>{formatEmployeeTime(shift.checkIn)}{overnight && shift.checkIn && <small>{dayFormatter.format(new Date(shift.date + 'T00:00:00+05:30'))}</small>}</dd></div>
      <div><dt><ArrowUpRight size={15} aria-hidden="true"/> Check-out now</dt>
        <dd>{formatEmployeeTime(checkOut)} <small>IST</small></dd></div>
      {shift.workLocation && <div className="employee-checkout-location"><dt><MapPin size={15} aria-hidden="true"/> Work location</dt><dd>{shift.workLocation}</dd></div>}
    </dl>
    {breakMinutes > 0 && <p className="employee-checkout-break">{breakMinutes} min recorded unpaid break deducted</p>}
  </section>;
}

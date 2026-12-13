import { businessDate } from '../shared/domain';
import type { LeavePolicy } from '../shared/employeeLeave';
import type { AttendanceCalendarDay, OfficeHours } from '../shared/employeePortal';
import type { Database } from './database';

type Effective<T> = { from: string; value: T };
const officeHoursId = 'employee-office-hours';
const leavePolicyId = 'employee-leave-policy';
const historyId = (id: string) => id + '-history';

export async function calendarSettingWrite<T>(db: Database, id: string, previous: T, next: T, today = businessDate()) {
  const key = historyId(id);
  const history = await db.get<Effective<T>[]>('portalMeta', key);
  const baseline = history?.data ?? [{ from: '', value: previous }];
  return {
    collection: 'portalMeta', id: key, updateTime: history?.updateTime,
    data: [...baseline.filter(version => version.from < today), { from: today, value: next }],
  };
}

export async function attendanceCalendar(db: Database, dates: string[], office: OfficeHours | null, holidays: string[]) {
  const [hours, leave] = await Promise.all([
    db.get<Effective<OfficeHours | null>[]>('portalMeta', historyId(officeHoursId)),
    db.get<Effective<LeavePolicy>[]>('portalMeta', historyId(leavePolicyId)),
  ]);
  const hoursNewest = [...(hours?.data ?? [])].reverse();
  const leaveNewest = [...(leave?.data ?? [])].reverse();
  const calendar: Record<string, AttendanceCalendarDay> = {};
  for (const date of dates) {
    const historicHours = hoursNewest.find(version => version.from <= date);
    const schedule = historicHours ? historicHours.value : office;
    const holidayDates = leaveNewest.find(version => version.from <= date)?.value.holidays ?? holidays;
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
    calendar[date] = { holiday: holidayDates.includes(date), scheduled: schedule ? schedule.weekdays.includes(weekday) : null };
  }
  return calendar;
}

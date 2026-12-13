import { businessDate } from './domain';
import type { OfficeHours } from './employeePortal';

export type OfficeClockWindow = { startsAt: number; endsAt: number };
const earlyCheckInMs = 30 * 60_000;
const dayMs = 86_400_000;

export function upcomingOfficeWindow(schedule: OfficeHours, now: number) {
  const firstDay = Date.parse(businessDate(new Date(now)));
  for (let offset = 0; offset <= 7; offset += 1) {
    const day = new Date(firstDay + offset * dayMs);
    if (!schedule.weekdays.includes(day.getUTCDay())) continue;
    const date = day.toISOString().slice(0, 10);
    const startsAt = Date.parse(date + 'T' + schedule.start + ':00+05:30');
    const endsAt = Date.parse(date + 'T' + schedule.end + ':00+05:30');
    if (now < endsAt) return { date, startsAt, endsAt, opensAt: startsAt - earlyCheckInMs };
  }
  return undefined;
}

export function nextOfficeCheckIn(schedule: OfficeHours | null, checkoutDate: string) {
  const midnight = Date.parse(checkoutDate + 'T00:00:00+05:30') + dayMs;
  return schedule ? upcomingOfficeWindow(schedule, midnight)?.opensAt ?? midnight : midnight;
}

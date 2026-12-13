/**
 * What the Activity log keeps, in one place.
 *
 * - Routine entries are left out: daily check-ins, check-outs and field reports already show who made them and when on their own
 *   record, and they would be most of the log.
 * - Everything else is kept for 30 days and then deleted for good, from the screen and from the database.
 */
const routine = /^(attendance:check-(in|out)|create-attendance|create-reports)$/;
export const isRoutine = (action: string) => routine.test(action);

/** Days an entry is kept. */
export const keepDays = 30;
/** The time before which entries are too old to keep. */
export const auditCutoff = (now = new Date()) => new Date(now.getTime() - keepDays * 86_400_000).toISOString();

const limit = (text: string, size: number) => text.length > size ? text.slice(0, size - 1) + '…' : text;
/** Pay, contact and identity details are named but never copied into the log; everything else shows old and new. */
const namedOnly = new Set(['compensation', 'phone', 'email', 'dateOfBirth', 'emergencyContact']);

/** "title: Associate → Senior Associate; compensation" for the fields that differ. Empty when nothing did. */
export function describeChanges(before: object, after: object): string {
  const was = before as Record<string, unknown>, now = after as Record<string, unknown>;
  const parts = Object.keys(now).filter(key => key !== 'revision' && JSON.stringify(was[key] ?? null) !== JSON.stringify(now[key] ?? null))
    .map(key => namedOnly.has(key) || typeof now[key] === 'object' ? key : `${key}: ${limit(String(was[key] ?? '—'), 40)} → ${limit(String(now[key] ?? '—'), 40)}`);
  return limit(parts.join('; '), 400);
}

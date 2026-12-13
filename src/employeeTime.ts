/** Format a stored HH:mm office time for display. */
export function formatEmployeeTime(time?: string) {
  if (!time) return '—';
  const hour = Number(time.slice(0, 2));
  return `${hour % 12 || 12}:${time.slice(3)} ${hour < 12 ? 'AM' : 'PM'}`;
}

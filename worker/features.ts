import { comingSoon } from '../shared/release';
import { holdableKeys } from '../shared/features';
import { isLocalDemo, type Env } from './environment';
import { HttpError } from './http';

/** The sections held back by shared/release.ts. Local development keeps everything open. */
export const heldSections = (env: Env): string[] => (isLocalDemo(env) ? [] : comingSoon);

/** Which holdable section an API address belongs to, if any. The employee list stays open: other forms use it to pick people. */
export function sectionOfRequest(pathname: string, method: string) {
  const [, , first, second] = pathname.split('/');
  if (first === 'modules' && holdableKeys.includes(second as never)) return second;
  if (first === 'offers') return 'offers';
  if (first === 'leave-requests' || first === 'leave-policy') return 'leave-requests';
  if (first === 'profile-corrections') return 'profile-corrections';
  if (first === 'templates' && !(second === 'published' && method === 'GET')) return 'templates';
  if (first === 'system' && second === 'audit') return 'audit';
  if (first === 'payroll-runs') return 'payslips';
  if (first === 'employees' && (second || method !== 'GET')) return 'employees';
  return null;
}

/** A held section cannot be reached through its API, whoever asks. */
export function blockIfSoon(env: Env, pathname: string, method: string, held = heldSections(env)) {
  const section = sectionOfRequest(pathname, method);
  if (section && held.includes(section)) throw new HttpError(403, 'This section is coming soon.');
}

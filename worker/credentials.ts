import { type ModuleInput } from '../shared/modules';
import { identifier } from '../shared/domain';
import { emulatorOrigin, type Env } from './environment';
import { serviceToken } from './googleAuth';
import { HttpError } from './http';

function identityOrigin(env: Env) {
  const emulator = emulatorOrigin(env, 'auth');
  return emulator ? emulator + '/identitytoolkit.googleapis.com/v1' : 'https://identitytoolkit.googleapis.com/v1';
}

async function accountsApi(env: Env) {
  const root = `${identityOrigin(env)}/projects/${env.FIREBASE_PROJECT_ID}/accounts`;
  const token = await serviceToken(env);
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };
  return { root, headers };
}

export async function staffIdentityEmails(env: Env, uids: string[]) {
  const { root, headers } = await accountsApi(env);
  const response = await fetch(root + ':lookup', {
    method: 'POST', headers, signal: AbortSignal.timeout(4000), body: JSON.stringify({ localId: uids }),
  });
  if (!response.ok) throw new HttpError(503, 'Staff emails could not be loaded.');
  const { users } = await response.json<{ users?: { localId: string; email?: string }[] }>();
  return new Map(users?.map(user => [user.localId, user.email]));
}

export async function findOrCreateStaffIdentity(env: Env, email: string, displayName: string) {
  const { root, headers } = await accountsApi(env);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)));
  const uid = 'staff-' + Array.from(hash.slice(0, 20), byte => byte.toString(16).padStart(2, '0')).join('');
  const created = await fetch(root, {
    method: 'POST', headers, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ localId: uid, email, displayName, password: crypto.randomUUID() + crypto.randomUUID() }),
  });
  if (created.ok) {
    const account = await created.json<{ localId: string }>();
    if (account.localId !== uid) throw new HttpError(503, 'The sign-in service returned an unexpected account.');
    return uid;
  }
  const failure = await created.json<{ error?: { message?: string } }>().catch(() => null);
  if (!['EMAIL_EXISTS', 'DUPLICATE_LOCAL_ID'].includes(failure?.error?.message ?? '')) {
    throw new HttpError(503, 'The sign-in account could not be created. Try again.');
  }
  const lookup = await fetch(root + ':lookup', {
    method: 'POST', headers, signal: AbortSignal.timeout(8000), body: JSON.stringify({ email: [email] }),
  });
  if (!lookup.ok) throw new HttpError(503, 'The existing sign-in account could not be checked. Try again.');
  const { users } = await lookup.json<{ users?: { localId: string; email?: string; emailVerified?: boolean; disabled?: boolean }[] }>();
  const existing = users?.find(user => user.email?.toLowerCase() === email);
  if (!existing || existing.disabled) throw new HttpError(409, 'Check this email and whether its Firebase account is enabled.');
  // A retry can resume an account created by this endpoint. Other accounts must have verified the email.
  if (existing.localId !== uid && !existing.emailVerified) {
    throw new HttpError(409, 'Firebase already has this email. Verify the email address before granting access.');
  }
  if (existing.localId.startsWith('employee-')) throw new HttpError(409, 'This email is reserved for an employee portal account.');
  return identifier.parse(existing.localId);
}

export async function provisionFieldIdentity(env: Env, input: ModuleInput<'credentials'>, uid: string) {
  const { root, headers } = await accountsApi(env);
  const result = await fetch(root, {
    method: 'POST', headers, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      localId: uid, email: input.email, displayName: input.title,
      password: crypto.randomUUID() + crypto.randomUUID(),
    }),
  });
  if (result.ok) {
    const { localId } = await result.json<{ localId: string }>();
    if (localId !== uid) throw new Error('Identity service returned a different account.');
    return;
  }
  const duplicate = await result.json<{ error?: { message?: string } }>().catch(() => null);
  if (!['EMAIL_EXISTS', 'DUPLICATE_LOCAL_ID'].includes(duplicate?.error?.message ?? '')) {
    throw new HttpError(503, 'The field identity could not be created. Retry provisioning.');
  }
  const lookup = await fetch(root + ':lookup', {
    method: 'POST', headers, signal: AbortSignal.timeout(8000), body: JSON.stringify({ localId: [uid] }),
  });
  if (!lookup.ok) throw new HttpError(503, 'The existing identity could not be checked.');
  const { users } = await lookup.json<{ users?: { localId: string; email?: string }[] }>();
  if (!users?.some(user => user.localId === uid && user.email?.toLowerCase() === input.email)) {
    throw new HttpError(409, 'This email already belongs to a different Firebase account.');
  }
}

export async function employeePasswordSetup(env: Env, email: string, name: string, uid: string) {
  const { root, headers } = await accountsApi(env);
  const provisioned = await fetch(root, {
    method: 'POST', headers, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ localId: uid, email, displayName: name, password: crypto.randomUUID() + crypto.randomUUID() }),
  });
  if (!provisioned.ok) {
    const failure = await provisioned.json<{ error?: { message?: string } }>().catch(() => null);
    if (!['EMAIL_EXISTS', 'DUPLICATE_LOCAL_ID'].includes(failure?.error?.message ?? '')) {
      throw new HttpError(503, 'The employee sign-in account could not be created. Try again.');
    }
    const lookup = await fetch(root + ':lookup', {
      method: 'POST', headers, signal: AbortSignal.timeout(8000), body: JSON.stringify({ localId: [uid] }),
    });
    if (!lookup.ok) throw new HttpError(503, 'The sign-in account could not be checked.');
    const { users } = await lookup.json<{ users?: { localId: string; email?: string; disabled?: boolean }[] }>();
    if (!users?.some(user => user.localId === uid && user.email?.toLowerCase() === email && !user.disabled)) {
      throw new HttpError(409, 'This email is unavailable for employee access. Check the employee’s email and existing accounts.');
    }
  } else if ((await provisioned.json<{ localId: string }>()).localId !== uid) {
    throw new HttpError(503, 'The sign-in service returned an unexpected account.');
  }

  const response = await fetch(root + ':sendOobCode', {
    method: 'POST', headers, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ requestType: 'PASSWORD_RESET', email, returnOobLink: true }),
  });
  if (!response.ok) throw new HttpError(503, 'The password setup link could not be created. Try again.');
  const result = await response.json<{ oobLink?: string }>();
  const code = result.oobLink && new URL(result.oobLink).searchParams.get('oobCode');
  if (!code) throw new HttpError(503, 'The sign-in service did not return a password setup code.');
  return code;
}

import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { identifier, roleSchema, type Staff } from '../shared/domain';
import { emulatorOrigin, type Env } from './environment';
import { database } from './database';

const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const staffSchema = z.object({
  uid: identifier, displayName: z.string().min(1), role: roleSchema,
  projectIds: z.array(identifier), territories: z.array(z.string().min(1).max(120)).optional(), active: z.boolean(),
});

export async function authenticatedUid(request: Request, env: Env): Promise<string | null> {
  const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
  if (!token || !env.FIREBASE_PROJECT_ID) return null;
  const emulator = emulatorOrigin(env, 'auth');
  let uid: string | undefined;
  try {
    if (emulator) {
      const response = await fetch(`${emulator}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=local-emulator`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }), signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return null;
      const result = await response.json<{ users?: { localId: string; disabled?: boolean }[] }>();
      const account = result.users?.[0];
      if (!account || account.disabled) return null;
      uid = account.localId;
    } else {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ['RS256'], audience: env.FIREBASE_PROJECT_ID,
        issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
        requiredClaims: ['exp', 'iat', 'sub', 'auth_time'],
      });
      if (typeof payload.auth_time !== 'number' || payload.auth_time > Date.now() / 1000 + 5) return null;
      uid = payload.sub;
    }
  } catch {
    return null;
  }
  return identifier.safeParse(uid).success ? uid! : null;
}

export async function authenticate(request: Request, env: Env): Promise<Staff | null> {
  const uid = await authenticatedUid(request, env);
  if (!uid || uid.startsWith('employee-')) return null;
  const record = await database(env).get<Staff>('portalStaff', uid);
  const staff = staffSchema.safeParse(record?.data);
  return staff.success && staff.data.active && staff.data.uid === uid ? staff.data : null;
}

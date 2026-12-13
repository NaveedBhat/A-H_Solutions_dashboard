import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type User } from 'firebase/auth';

const emulator = import.meta.env.DEV && import.meta.env.VITE_AUTH_EMULATOR;
export const usesLocalAuth = Boolean(emulator);
const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
export function portalAuth(name?: string) {
  if (!projectId || !apiKey) return null;
  const instance = getAuth(initializeApp({
    projectId, apiKey, authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  }, name));
  if (emulator) connectAuthEmulator(instance, emulator, { disableWarnings: true });
  return instance;
}

export const auth = window.location.pathname.replace(/\/$/, '') === '/employee' ? null : portalAuth();

const busy = new Set([502, 503, 504, 522, 524]);
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * One call to the API. Reading data is retried automatically (twice) when the service is busy for a moment, so a short hiccup
 * never reaches the person. Saving is never retried automatically: a repeated save could be applied twice.
 */
export async function request(user: User, path: string, data?: unknown) {
  const write = data !== undefined;
  for (let attempt = 0; ; attempt += 1) {
    const token = await user.getIdToken();
    let response: Response | undefined;
    try {
      response = await fetch('/api' + path, {
        method: write ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${token}`, ...(write ? { 'Content-Type': 'application/json' } : {}) },
        body: write ? JSON.stringify(data) : undefined,
      });
    } catch {
      if (write || attempt >= 2) throw new Error('The connection was interrupted. Check your internet and try again.');
    }
    if (response?.ok) return response;
    if (response && (!busy.has(response.status) || write || attempt >= 2)) {
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (result.error) throw new Error(result.error);
      throw new Error(busy.has(response.status) ? 'The service was busy for a moment. Please try again.' : 'The request could not be completed.');
    }
    await pause(400 * (attempt + 1));
  }
}
export async function api<T>(user: User, path: string, data?: unknown): Promise<T> {
  return (await request(user, path, data)).json();
}
export type PageResult<T> = { items: T[]; next: string | null };

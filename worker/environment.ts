export interface Env {
  FIREBASE_PROJECT_ID: string;
  FIREBASE_SERVICE_ACCOUNT?: string;
  FIREBASE_AUTH_EMULATOR?: string;
  /** 'true' only in the local demo (needs a demo- project and the auth emulator): skips the production issuing switches. */
  LOCAL_DEMO?: string;
  OFFER_ISSUANCE_ENABLED?: string;
  DOCUMENT_TEMPLATES_APPROVED?: string;
  DIRECTOR_SIGNATURE_KEY?: string;
  COMPANY_STAMP_KEY?: string;
  /** 'true' builds PDFs on the server (needs the paid Workers plan). Otherwise staff browsers build them. */
  SERVER_PDF?: string;
  EMPLOYEE_PORTAL_ENABLED?: string;
  DB: D1Database;
  DOCUMENTS: R2Bucket;
  /** Second private bucket holding a copy of every issued PDF, so one accidental deletion is never permanent. */
  BACKUPS?: R2Bucket;
  ASSETS: Fetcher;
}

export function emulatorOrigin(env: Env, kind: 'auth') {
  const origin = kind === 'auth' ? env.FIREBASE_AUTH_EMULATOR : undefined;
  if (!origin) return undefined;
  if (!env.FIREBASE_PROJECT_ID.startsWith('demo-') || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
    throw new Error('Emulator endpoints require a loopback host and a demo project.');
  }
  return origin;
}
export const isLocalDemo = (env: Env) => env.LOCAL_DEMO === 'true' && env.FIREBASE_PROJECT_ID.startsWith('demo-') && Boolean(emulatorOrigin(env, 'auth'));

/** Server-side PDFs are used on a paid plan and in the local demo; otherwise the browser builds them and uploads the result. */
export const serverPdf = (env: Env) => env.SERVER_PDF === 'true' || isLocalDemo(env);

export const employeePortalEnabled = (env: Env) => isLocalDemo(env) || env.EMPLOYEE_PORTAL_ENABLED === 'true';

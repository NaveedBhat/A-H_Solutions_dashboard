import { EmployeeWorkspace } from './EmployeeWorkspace';
import { useEffect, useState, type FormEvent } from 'react';
import { confirmPasswordReset, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, verifyPasswordResetCode, type User } from 'firebase/auth';
import { ArrowRight } from 'lucide-react';
import type { EmployeePortalSession } from '../shared/employeePortal';
import { api, portalAuth } from './client';

const employeeAuth = portalAuth('employee-portal');
const initialCode = new URLSearchParams(window.location.hash.slice(1)).get('setup');
if (initialCode) window.history.replaceState(null, '', window.location.pathname);

export default function EmployeePortal() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<EmployeePortalSession>();
  const [mode, setMode] = useState<'login' | 'recovery' | 'setup'>(initialCode ? 'setup' : 'login');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(Boolean(employeeAuth));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!employeeAuth) return;
    let sequence = 0;
    const unsubscribe = onAuthStateChanged(employeeAuth, async user => {
      const attempt = ++sequence;
      setUser(user);
      setProfile(undefined);
      if (!user || mode === 'setup') {
        setChecking(false);
        return;
      }
      setChecking(true);
      try {
        const result = await api<EmployeePortalSession>(user, '/employee-portal/session');
        if (attempt === sequence) setProfile(result);
      } catch (failure) {
        if (attempt === sequence) {
          setError(failure instanceof Error ? failure.message : 'Could not verify employee access.');
          await signOut(employeeAuth!);
        }
      } finally {
        if (attempt === sequence) setChecking(false);
      }
    });
    return () => { sequence += 1; unsubscribe(); };
  }, [mode]);

  function show(next: 'login' | 'recovery') {
    setMode(next);
    setError('');
    setNotice('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!employeeAuth || busy) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get('email') ?? '').trim();
    const password = String(fields.get('password') ?? '');
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'setup' && initialCode) {
        const invitedEmail = await verifyPasswordResetCode(employeeAuth, initialCode);
        await confirmPasswordReset(employeeAuth, initialCode, password);
        setMode('login');
        try {
          await signInWithEmailAndPassword(employeeAuth, invitedEmail, password);
        } catch {
          setNotice('Password saved. Sign in with your work email and new password.');
        }
      } else if (mode === 'recovery') {
        await sendPasswordResetEmail(employeeAuth, email);
        setNotice('If an account exists for this email, check your inbox for a reset link.');
      } else {
        await signInWithEmailAndPassword(employeeAuth, email, password);
      }
    } catch (failure) {
      const code = (failure as { code?: string }).code;
      if (code === 'auth/network-request-failed') setError('Could not reach sign-in. Check your connection and try again.');
      else if (mode === 'recovery') setNotice('If an account exists for this email, check your inbox for a reset link.');
      else if (mode === 'setup') setError(code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements'
        ? 'Choose a stronger password and try again.' : 'This invitation link could not be used. Ask your administrator for a new link.');
      else setError('Sign-in failed. Check your work email and password.');
    } finally { setBusy(false); }
  }

  if (profile && user) return <EmployeeWorkspace user={user} profile={profile} onSignOut={() => signOut(employeeAuth!)}/>;
  const title = mode === 'setup' ? 'Set your password' : mode === 'recovery' ? 'Reset your password' : 'Employee sign-in';
  return <div className="employee-portal">
    <header className="employee-portal-header">
      <div><img src="/brand/logo-mark.webp" alt="" width="40" height="40"/><strong>A&amp;H Solutions</strong></div>
    </header>
    <main className="employee-portal-entry">
      <section aria-labelledby="employee-portal-title" className="employee-portal-card">
        <span className="employee-portal-label">Employee portal</span>
        <h1 id="employee-portal-title">{title}</h1>
        {!employeeAuth ? <p role="alert">Employee sign-in is unavailable.</p> : checking ? <p role="status">Checking employee access…</p>
          : <form key={mode} onSubmit={submit}>
            {mode !== 'setup' && <label>Work email<input name="email" type="email" required autoComplete="username"/></label>}
            {mode !== 'recovery' && <label>{mode === 'setup' ? 'New password' : 'Password'}
              <input name="password" type="password" required minLength={mode === 'setup' ? 12 : undefined}
                autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}/>
            </label>}
            {mode === 'setup' && <p>Use at least 12 characters.</p>}
            {error && <p role="alert" className="error">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            <button className="button primary" disabled={busy}>{mode === 'setup' ? 'Set password' : mode === 'recovery' ? 'Send reset link' : 'Sign in'} <ArrowRight size={17}/></button>
            {mode !== 'setup' && <button className="text-link" type="button" disabled={busy}
              onClick={() => show(mode === 'login' ? 'recovery' : 'login')}>{mode === 'login' ? 'Forgot password?' : 'Back to sign-in'}</button>}
          </form>}
      </section>
    </main>
  </div>;
}

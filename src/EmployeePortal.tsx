import { EmployeeWorkspace } from './EmployeeWorkspace';
import { PortalLoading } from './LoadingIndicator';
import { useEffect, useState, type FormEvent } from 'react';
import { FirebaseError } from 'firebase/app';
import { confirmPasswordReset, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, verifyPasswordResetCode, type User } from 'firebase/auth';
import { ArrowLeft, ArrowRight, ArrowUpRight, Eye, EyeOff, KeyRound, LogIn } from 'lucide-react';
import type { EmployeePortalSession } from '../shared/employeePortal';
import { api, portalAuth, usesLocalAuth } from './client';

const employeeAuth = portalAuth('employee-portal');
function passwordSetupCode() {
  const query = new URLSearchParams(window.location.search);
  return new URLSearchParams(window.location.hash.slice(1)).get('setup')
    ?? (query.get('mode') === 'resetPassword' ? query.get('oobCode') : null);
}

export default function EmployeePortal() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<EmployeePortalSession>();
  const [setupCode] = useState(passwordSetupCode);
  const [showPassword, setShowPassword] = useState(false);
  const [workEmail, setWorkEmail] = useState('');
  const [mode, setMode] = useState<'login' | 'recovery' | 'setup'>(setupCode ? 'setup' : 'login');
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
          const expired = failure instanceof FirebaseError
            && ['auth/invalid-refresh-token', 'auth/user-token-expired', 'auth/invalid-user-token'].includes(failure.code);
          if (expired) {
            setWorkEmail(user.email ?? '');
            setNotice('Your session expired. Sign in again to continue.');
          } else {
            setError(failure instanceof FirebaseError ? 'Could not verify employee access. Sign in again to retry.'
              : failure instanceof Error ? failure.message : 'Could not verify employee access.');
          }
          try {
            await signOut(employeeAuth!);
          } catch {
            if (attempt === sequence) setError('Could not clear your session. Reload this page and sign in again.');
          }
        }
      } finally {
        if (attempt === sequence) setChecking(false);
      }
    });
    return () => { sequence += 1; unsubscribe(); };
  }, [mode]);

  useEffect(() => {
    if (setupCode) window.history.replaceState(null, '', window.location.pathname);
  }, [setupCode]);

  const recoveryNotice = usesLocalAuth
    ? 'Check the terminal running the local Firebase Auth emulator for the reset link. Local preview does not send email.'
    : 'If an account exists for this email, check your inbox for a reset link.';

  function show(next: 'login' | 'recovery') {
    setMode(next);
    setShowPassword(false);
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
      if (mode === 'setup' && setupCode) {
        if (password !== fields.get('confirmation')) {
          setError('Enter the same password in both fields.');
          return;
        }
        const invitedEmail = await verifyPasswordResetCode(employeeAuth, setupCode);
        await confirmPasswordReset(employeeAuth, setupCode, password);
        setWorkEmail(invitedEmail);
        show('login');
        try {
          await signInWithEmailAndPassword(employeeAuth, invitedEmail, password);
        } catch {
          setNotice('Password saved. Sign in with your work email and new password.');
        }
      } else if (mode === 'recovery') {
        await sendPasswordResetEmail(employeeAuth, email);
        setNotice(recoveryNotice);
      } else {
        await signInWithEmailAndPassword(employeeAuth, email, password);
      }
    } catch (failure) {
      const code = (failure as { code?: string }).code;
      if (code === 'auth/network-request-failed') setError('Could not reach sign-in. Check your connection and try again.');
      else if (mode === 'recovery') setNotice(recoveryNotice);
      else if (mode === 'setup') setError(code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements'
        ? 'Choose a stronger password and try again.' : 'This link may have expired or already been used. Request a new password reset link.');
      else setError('Sign-in failed. Check your work email and password.');
    } finally { setBusy(false); }
  }

  if (profile && user) return <EmployeeWorkspace user={user} profile={profile} onSignOut={() => signOut(employeeAuth!)}/>;
  if (checking) return <PortalLoading label="Checking your session"/>;
  const title = mode === 'setup' ? 'Set your password' : mode === 'recovery' ? 'Reset your password' : 'Employee sign-in';
  return <div className="employee-portal">
    <header className="employee-portal-header">
      <div className="employee-auth-topbar">
        <div className="employee-auth-brand"><img src="/brand/logo-mark.webp" alt="" width="40" height="40"/><strong>A&amp;H Solutions</strong></div>
        <a href="/">Staff sign-in <ArrowUpRight size={15} aria-hidden="true"/></a>
      </div>
    </header>
    <main className="employee-portal-entry">
      <div className="employee-auth-shell">
        <aside className="employee-auth-context" aria-label="A&H Solutions Employee Portal">
          <img src="/brand/logo-mark.webp" width="88" height="88" alt=""/>
          <h2>A&amp;H Solutions</h2>
          <p>Employee portal</p>
        </aside>
      <section aria-labelledby="employee-portal-title" className="employee-portal-card">
        <header className="employee-auth-heading">
          <span className="employee-auth-icon" aria-hidden="true">{mode === 'login' ? <LogIn size={22}/> : <KeyRound size={22}/>}</span>
          <h1 id="employee-portal-title">{title}</h1>
        </header>
        <p className="employee-auth-intro">{mode === 'login' ? 'Sign in with your work email.'
          : mode === 'recovery' ? 'Enter your work email to request a password reset link.'
          : 'Choose a new password with at least 12 characters.'}</p>
        {!employeeAuth ? <p role="alert">Employee sign-in is unavailable.</p> : <form key={mode} onSubmit={submit}>
            {mode !== 'setup' && <label>Work email<input name="email" type="email" required autoComplete="username"
              value={workEmail} onChange={event => setWorkEmail(event.target.value)}/></label>}
            {mode !== 'recovery' && <>
              <label htmlFor="employee-password">{mode === 'setup' ? 'New password' : 'Password'}</label>
              <div className="employee-auth-password">
                <input id="employee-password" name="password" type={showPassword ? 'text' : 'password'} required
                  minLength={mode === 'setup' ? 12 : undefined} autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}/>
                <button type="button" className="icon-button" aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
              </div>
            </>}
            {mode === 'setup' && <label>Confirm password<input name="confirmation" type={showPassword ? 'text' : 'password'}
              required autoComplete="new-password"/></label>}
            {error && <p role="alert" className="error">{error}</p>}
            {notice && <p role="status" className="employee-auth-notice">{notice}</p>}
            <button className="button primary employee-auth-submit" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'setup' ? 'Save new password' : mode === 'recovery' ? 'Send reset link' : 'Sign in'}
              <ArrowRight size={17} aria-hidden="true"/>
            </button>
            <div className="employee-auth-links">
              <button className="text-link" type="button" disabled={busy}
                onClick={() => show(mode === 'login' || mode === 'setup' ? 'recovery' : 'login')}>
                {mode === 'recovery' && <ArrowLeft size={14} aria-hidden="true"/>}
                {mode === 'login' ? 'Forgot password?' : mode === 'setup' ? 'Request a new link' : 'Back to sign-in'}
              </button>
              {mode === 'setup' && <button type="button" className="text-link" disabled={busy} onClick={() => show('login')}>Back to sign-in</button>}
            </div>
          </form>}
      </section>
      </div>
    </main>
  </div>;
}

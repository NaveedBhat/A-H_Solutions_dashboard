import { useId, useRef, useState, type FormEvent } from 'react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword, type User } from 'firebase/auth';
import { KeyRound } from 'lucide-react';

function passwordError(error: unknown) {
  switch ((error as { code?: string })?.code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
      return 'The current password is incorrect.';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'Choose a stronger password that meets your account’s password requirements.';
    case 'auth/user-token-expired':
    case 'auth/user-disabled':
    case 'auth/requires-recent-login':
      return 'Sign in again before changing your password.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes before trying again.';
    case 'auth/network-request-failed':
      return 'Check your connection and try again.';
    default:
      return 'Could not change your password. Try again.';
  }
}

export function ChangePassword({ user, employee = false }: { user: User; employee?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const heading = useId();
  const requirement = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !user.email) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const current = String(values.get('currentPassword') ?? '');
    const next = String(values.get('newPassword') ?? '');
    setError('');
    if (next !== values.get('confirmation')) {
      setError('The new passwords do not match.');
      const confirmation = form.elements.namedItem('confirmation');
      if (confirmation instanceof HTMLInputElement) confirmation.focus();
      return;
    }
    if (next === current) {
      setError('Choose a new password that differs from your current password.');
      return;
    }

    setBusy(true);
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
      await updatePassword(user, next);
      form.reset();
      setSaved(true);
      dialog.current?.close();
    } catch (failure) {
      setError(passwordError(failure));
    } finally {
      setBusy(false);
    }
  }

  if (!user.email) return null;
  return <section className={employee ? 'employee-panel account-password' : 'panel account-password'} aria-labelledby={heading}>
    <header><h2 id={heading}>Account security</h2></header>
    <button type="button" className="button" onClick={() => {
      setSaved(false);
      setError('');
      dialog.current?.showModal();
    }}><KeyRound size={16} aria-hidden="true"/> Change password</button>
    {saved && <p className="password-change-result" role="status">Password changed.</p>}
    <dialog ref={dialog} className="password-change-dialog" aria-labelledby={title}
      onCancel={event => { if (busy) event.preventDefault(); }}
      onClose={event => event.currentTarget.querySelector('form')?.reset()}>
      <h2 id={title}>Change password</h2>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>Current password<input autoFocus name="currentPassword" type="password" autoComplete="current-password" required/></label>
          <div className="password-change-new">
            <label>New password<input name="newPassword" type="password" autoComplete="new-password"
              minLength={employee ? 12 : undefined} aria-describedby={employee ? requirement : undefined} required/></label>
            {employee && <small id={requirement}>Use at least 12 characters.</small>}
          </div>
          <label>Confirm new password<input name="confirmation" type="password" autoComplete="new-password" required/></label>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="password-change-actions">
          <button type="button" className="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="button primary" disabled={busy}>{busy ? 'Changing password…' : 'Save password'}</button>
        </div>
      </form>
    </dialog>
  </section>;
}

import { useId, useRef, useState } from 'react';

export function useConfirmSignOut(signOut: () => Promise<void>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await signOut();
      dialog.current?.close();
    } catch {
      setError('Sign-out failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return {
    open: () => {
      setError('');
      dialog.current?.showModal();
    },
    dialog: <dialog ref={dialog} className="signout-dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <h2 id={titleId}>Sign out?</h2>
      <p id={descriptionId}>Are you sure you want to sign out?</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="signout-dialog-actions">
        <button type="button" className="button" disabled={busy} onClick={() => dialog.current?.close()} autoFocus>Cancel</button>
        <button type="button" className="button primary" disabled={busy} onClick={() => void confirm()}>{busy ? 'Signing out…' : 'Sign out'}</button>
      </div>
    </dialog>,
  };
}

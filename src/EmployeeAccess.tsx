import './employeePortal.css';
import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Employee } from '../shared/domain';
import type { EmployeePortalAccount } from '../shared/employeePortal';
import { api } from './client';

const labels = { 'not-invited': 'No invitation', invited: 'Invitation created', active: 'Active', disabled: 'Disabled' };

export function EmployeeAccess({ user, employee }: { user: User; employee: Employee }) {
  const path = '/employee-access/' + employee.id;
  const [account, setAccount] = useState<EmployeePortalAccount>();
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    void api<EmployeePortalAccount>(user, path)
      .then(value => { if (current) setAccount(value); })
      .catch((failure: Error) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [user, path]);

  async function update(action: 'invite' | 'disable') {
    if (action === 'disable' && !window.confirm('Disable employee portal access for ' + employee.name + '?')) return;
    setBusy(true);
    setError('');
    setNotice('');
    setLink('');
    try {
      const { invitationCode, ...next } = await api<EmployeePortalAccount>(user, path, { action });
      setAccount(next);
      if (invitationCode) {
        const url = new URL('/employee', window.location.origin);
        url.hash = new URLSearchParams({ setup: invitationCode }).toString();
        setLink(url.href);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Employee access could not be updated.');
    } finally { setBusy(false); }
  }

  const emailChanged = account?.email && account.email !== employee.email?.trim().toLowerCase();
  const canInvite = employee.status !== 'Inactive' && employee.email && !emailChanged &&
    (account?.state === 'not-invited' || account?.state === 'invited');
  return <details className="employee-profile-history">
    <summary>Employee portal access</summary>
    <p>{account ? labels[account.state] : error ? 'Access status unavailable' : 'Checking access…'} · {account?.email || employee.email || 'No work email on file'}</p>
    {emailChanged && <p role="status">The profile email differs from the account email. Portal access is blocked while they differ.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="employee-access-actions">
      {canInvite && <button className="button" disabled={busy} onClick={() => void update('invite')}>Create invitation link</button>}
      {(account?.state === 'active' || account?.state === 'invited') &&
        <button className="button" disabled={busy} onClick={() => void update('disable')}>Disable access</button>}
    </div>
    {link && <div className="employee-invite-link">
      <p>Share this password setup link privately with {account?.email}.</p>
      <label>Invitation link<input readOnly value={link} onFocus={event => event.currentTarget.select()}/></label>
      <button className="button" onClick={() => void navigator.clipboard.writeText(link)
        .then(() => setNotice('Invitation link copied.'))
        .catch(() => setNotice('Select the link and copy it manually.'))}>Copy link</button>
      {notice && <p role="status">{notice}</p>}
    </div>}
  </details>;
}

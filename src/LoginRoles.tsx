import { useId, type KeyboardEvent } from 'react';
import { staffPortalRoles as roles, staffPortalTabs, type StaffPortalRole as LoginRole } from '../shared/staffAccess';
export type { StaffPortalRole as LoginRole } from '../shared/staffAccess';

const summaries: Record<LoginRole, string> = {
  admin: 'Manage staff access, review operations, and approve and issue official documents.',
  hr: 'Manage employee records and prepare offers and agreements for approval.',
  tl: 'View daily attendance, performance tracking, Jio Fiber Reports, and leave requests.',
};

export function LoginRoles({ selected, onSelect }: { selected: LoginRole; onSelect: (role: LoginRole) => void }) {
  const id = useId();

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (index + roles.length - 1) % roles.length; break;
      case 'ArrowRight': next = (index + 1) % roles.length; break;
      case 'Home': next = 0; break;
      case 'End': next = roles.length - 1; break;
      default: return;
    }
    event.preventDefault();
    onSelect(roles[next]!);
    document.getElementById(`${id}-tab-${roles[next]}`)?.focus();
  }

  return <div className="login-roles">
    <div className="login-role-tabs" role="tablist" aria-label="Staff roles">
      {roles.map((role, index) => <button type="button" role="tab" key={role} id={`${id}-tab-${role}`}
        aria-selected={selected === role} aria-controls={`${id}-panel-${role}`}
        tabIndex={selected === role ? 0 : -1} onClick={() => onSelect(role)} onKeyDown={event => navigate(event, index)}>
        {staffPortalTabs[role]}
      </button>)}
    </div>
    {roles.map(role => <p role="tabpanel" key={role} id={`${id}-panel-${role}`} aria-labelledby={`${id}-tab-${role}`}
      hidden={selected !== role} tabIndex={selected === role ? 0 : -1}>{summaries[role]}</p>)}
    <p className="login-role-note">Sign in with your assigned staff account.</p>
  </div>;
}

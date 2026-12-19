import { PortalSuggestions } from './PortalSuggestions';
import { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Employee } from '../shared/domain';
import { useSearch } from './useSearch';

/** Pick an active employee by typing part of a name or code; the whole directory is searched, not just the first page. */
export function EmployeePicker({ user, name, label: inputLabel = 'Employee', required = true, activeOnly = true, onSelect }: {
  user: User; name?: string; label?: string; required?: boolean; activeOnly?: boolean; onSelect?: (employee: Employee) => void;
}) {
  const [text, setText] = useState('');
  const known = useRef(new Map<string, Employee>());
  const label = (employee: Employee) => `${employee.name} · ${employee.code}`;
  const chosen = known.current.get(text);
  const found = useSearch<Employee>(user, '/employees', chosen ? '' : text);
  const choices = (found?.items ?? []).filter(employee => !activeOnly || employee.status === 'Active');
  for (const employee of choices) known.current.set(label(employee), employee);
  return <>
    {name && <input type="hidden" name={name} value={chosen?.id ?? ''}/>}
    <PortalSuggestions label={inputLabel} placeholder="Type a name or Employee ID" value={text} required={required}
      valid={Boolean(chosen)} choices={choices.map(label)} onChange={value => {
        setText(value);
        const employee = known.current.get(value);
        if (employee) onSelect?.(employee);
      }}/>
  </>;
}

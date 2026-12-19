import { useDropdownPlacement } from './useDropdownPlacement';
import { Search } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

export function PortalSuggestions({ label, placeholder, value, choices, valid, required = true, onChange }: {
  label: string;
  placeholder: string;
  value: string;
  choices: string[];
  valid: boolean;
  required?: boolean;
  onChange: (text: string) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const open = focused && !valid && choices.length > 0;
  const highlighted = open ? choices[active] : undefined;

  useDropdownPlacement(open, input, list, choices.length, false);

  useEffect(() => {
    input.current?.setCustomValidity(value && !valid ? 'Choose an employee from the list.' : '');
  }, [value, valid]);

  useEffect(() => {
    const menu = list.current;
    const option = menu?.children[active];
    if (!open || !menu || !option) return;
    const bounds = menu.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.top < bounds.top) menu.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) menu.scrollTop += row.bottom - bounds.bottom;
  }, [open, active]);

  function choose(choice: string) {
    onChange(choice);
    setActive(-1);
    setFocused(false);
  }

  return <div className="portal-suggestions">
    <span className="search search-picker"><Search aria-hidden="true"/>
      <input ref={input} role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={open}
        aria-controls={open ? id : undefined} aria-activedescendant={highlighted ? id + '-' + active : undefined}
        placeholder={placeholder} autoComplete="off" required={required} value={value}
        onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setActive(-1); }}
        onChange={event => { onChange(event.target.value); setFocused(true); setActive(-1); }}
        onKeyDown={event => {
          if (event.key === 'Escape' && open) { setFocused(false); setActive(-1); event.stopPropagation(); }
          else if (event.key === 'Enter' && highlighted) choose(highlighted);
          else if (event.key === 'ArrowDown' && choices.length) {
            setFocused(true);
            setActive(index => Math.min(index + 1, choices.length - 1));
          } else if (event.key === 'ArrowUp' && choices.length) {
            setFocused(true);
            setActive(index => index < 0 ? choices.length - 1 : Math.max(index - 1, 0));
          } else return;
          event.preventDefault();
        }}/>
    </span>
    {open && <div ref={list} id={id} className="employee-location-menu" role="listbox" aria-label={label}>
      {choices.map((choice, index) => <div key={choice} id={id + '-' + index} className="employee-location-option"
        role="option" aria-selected={index === active} data-active={index === active}
        onPointerDown={event => event.preventDefault()} onClick={() => choose(choice)}>{choice}</div>)}
    </div>}
  </div>;
}

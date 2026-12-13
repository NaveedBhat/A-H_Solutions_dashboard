import { useDropdownPlacement } from './useDropdownPlacement';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, type LucideIcon } from 'lucide-react';

export function EmployeeDropdown<T extends string | number>({ label, value, options, onChange, disabled,
  placeholder = 'Select an option', placeholderIcon, compact = false, id: triggerId, autoFocus, required, openDownward = false }: {
  id?: string; autoFocus?: boolean; required?: boolean; openDownward?: boolean; label: string; value: T | ''; options: readonly { value: T; label: string; icon?: LucideIcon }[];
  onChange: (value: T) => void; disabled?: boolean; placeholder?: string; placeholderIcon?: LucideIcon; compact?: boolean;
}) {
  const id = useId();
  const labelId = id + '-label';
  const valueId = id + '-value';
  const listId = id + '-list';
  const optionId = (index: number) => id + '-option-' + index;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = useRef({ text: '', at: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const selected = options.find(option => option.value === value);
  const SelectedIcon = selected?.icon ?? placeholderIcon;

  useDropdownPlacement(open, trigger, list, options.length, openDownward);

  useEffect(() => {
    if (open) list.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    const menu = list.current;
    const option = menu?.children[active];
    if (!open || !menu || !option) return;
    const bounds = menu.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.top < bounds.top) menu.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) menu.scrollTop += row.bottom - bounds.bottom;
  }, [open, active]);

  function choose(index: number) {
    onChange(options[index].value);
    setOpen(false);
    trigger.current?.focus();
  }

  function expand(fallback: number) {
    typed.current = { text: '', at: 0 };
    setActive(selected ? options.indexOf(selected) : fallback);
    setOpen(true);
  }

  return <div className={'employee-location-picker' + (compact ? ' employee-dropdown-compact' : '')} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <span id={labelId} className={compact ? 'sr-only' : 'employee-location-label'}>{label}</span>
    <button ref={trigger} id={triggerId} autoFocus={autoFocus} type="button" className="employee-location-trigger" disabled={disabled || !options.length}
      aria-labelledby={labelId + ' ' + valueId} aria-haspopup="listbox"
      aria-expanded={open} aria-controls={open ? listId : undefined}
      onClick={() => open ? setOpen(false) : expand(0)}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          expand(event.key === 'ArrowDown' ? 0 : options.length - 1);
        }
      }}>
      {SelectedIcon && <span className="employee-location-icon"><SelectedIcon size={18} aria-hidden="true"/></span>}
      <span id={valueId} className="employee-dropdown-value">{selected?.label ?? placeholder}</span>
      <ChevronDown className="employee-location-chevron" size={17} aria-hidden="true"/>
    </button>
    {open && <div ref={list} id={listId} role="listbox" tabIndex={-1}
      aria-labelledby={labelId} aria-required={required || undefined} aria-activedescendant={optionId(active)}
      className="employee-location-menu" onKeyDown={event => {
        switch (event.key) {
          case 'ArrowDown': setActive(index => Math.min(index + 1, options.length - 1)); break;
          case 'ArrowUp': setActive(index => Math.max(index - 1, 0)); break;
          case 'Home': setActive(0); break;
          case 'End': setActive(options.length - 1); break;
          case 'Enter':
          case ' ': choose(active); break;
          case 'Escape': setOpen(false); trigger.current?.focus(); event.stopPropagation(); break;
          default: {
            if (event.key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) return;
            const now = Date.now();
            const letter = event.key.toLowerCase();
            const previous = now - typed.current.at < 650 ? typed.current.text : '';
            const query = previous === letter ? letter : previous + letter;
            typed.current = { text: query, at: now };
            const first = query.length === 1 ? active + 1 : active;
            for (let offset = 0; offset < options.length; offset++) {
              const index = (first + offset) % options.length;
              if (options[index].label.toLowerCase().startsWith(query)) {
                setActive(index);
                break;
              }
            }
          }
        }
        event.preventDefault();
      }}>
      {options.map(({ value: optionValue, label: optionLabel, icon: Icon }, index) => {
        return <div key={optionValue} id={optionId(index)} role="option"
          aria-selected={optionValue === value} data-active={active === index}
          className="employee-location-option" onPointerMove={() => setActive(index)}
          onPointerDown={event => event.preventDefault()} onClick={() => choose(index)}>
          {Icon && <span className="employee-location-icon"><Icon size={18} aria-hidden="true"/></span>}
          <span className="employee-dropdown-value">{optionLabel}</span>
          {optionValue === value && <Check size={16} aria-hidden="true"/>}
        </div>;
      })}
    </div>}
  </div>;
}

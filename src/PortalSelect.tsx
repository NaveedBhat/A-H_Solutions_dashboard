import './employeePortal.css';
import { Children, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { EmployeeDropdown } from './EmployeeDropdown';

type OptionProps = { value?: string | number; disabled?: boolean; children?: ReactNode };

export function PortalSelect({ label, name, value, defaultValue, onChange, disabled, required, autoFocus, id, openDownward, children }: {
  label: string;
  name?: string;
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  id?: string;
  openDownward?: boolean;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const entries = Children.toArray(children).flatMap(child => {
    if (!isValidElement<OptionProps>(child) || child.type !== 'option') return [];
    const label = Children.toArray(child.props.children).join('');
    return [{ label, value: String(child.props.value ?? label), disabled: child.props.disabled }];
  });
  const options = entries.filter(option => !option.disabled);
  const initial = String(defaultValue ?? options[0]?.value ?? '');
  const [selection, setSelection] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const selected = String(value ?? selection ?? initial);
  const fieldValue = options.some(option => option.value === selected) ? selected : '';
  const placeholder = entries.find(option => option.disabled && option.value === '')?.label;
  const unavailable = disabled || (!required && options.length === 0);

  useEffect(() => {
    const form = root.current?.closest('form');
    const reset = () => { setSelection(undefined); setInvalid(false); };
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, []);

  return <div className="portal-select" ref={root}>
    <EmployeeDropdown id={id} label={label} compact value={fieldValue} placeholder={placeholder} autoFocus={autoFocus} openDownward={openDownward}
      options={options} disabled={unavailable} required={required}
      onChange={next => { setSelection(next); setInvalid(false); onChange?.(next); }}/>
    {name && <input type="hidden" name={name} value={fieldValue} disabled={disabled}/>}
    {required && !disabled && <input className="portal-select-validation sr-only" aria-hidden="true" tabIndex={-1}
      value={fieldValue} onChange={() => {}} required onInvalid={event => {
        event.preventDefault();
        setInvalid(true);
        const trigger = root.current?.querySelector('button');
        if (document.activeElement?.closest('.portal-select') === null) trigger?.focus();
      }}/>}
    {required && !disabled && invalid && !fieldValue && <p className="error" role="alert">Choose an option for {label.toLowerCase()}.</p>}
  </div>;
}

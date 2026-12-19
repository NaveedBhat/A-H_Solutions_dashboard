import { useEffect, useRef, useState, type FormEvent } from 'react';
import { jioFiberRetainerRole, jioFiberTeamLeadDesignation, designationTemplateSchema, type AgreementRole, type DesignationTemplate, type DesignationTemplateInput } from '../shared/modules';
import { AgreementCompensation, collectCompensation, compensationDefaults } from './AgreementCompensation';

const payChoices: { label: string; role: AgreementRole }[] = [
  { label: 'Fixed salary', role: 'Full Stack Web Developer' },
  { label: 'Profit share only', role: 'Project Manager' },
  { label: 'Target-based payout', role: 'Sales Manager' },
  { label: 'Per-candidate payout', role: 'HR / Talent Acquisition' },
  { label: 'Government retainer', role: 'Operation Head (Government Projects)' },
];

export function DesignationTemplateDialog({ initialRole, jioFiberOnly = false, create, onSaved, onCancel }: {
  initialRole: AgreementRole;
  jioFiberOnly?: boolean;
  create: (input: DesignationTemplateInput) => Promise<DesignationTemplate>;
  onSaved: (template: DesignationTemplate) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [role, setRole] = useState(jioFiberOnly ? jioFiberRetainerRole : initialRole);
  const [name, setName] = useState('');
  const [values, setValues] = useState<Partial<Record<AgreementRole, Record<string, string>>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const amounts = values[role] ?? compensationDefaults(role);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (jioFiberOnly && name.trim().toLowerCase() === jioFiberTeamLeadDesignation.toLowerCase()) {
      setError('Team Lead is already available in the designation choices.');
      return;
    }
    const parsed = designationTemplateSchema.safeParse({ name, position: role, compensation: collectCompensation(role, amounts, true) });
    if (!parsed.success) {
      setError(parsed.error.issues.find(issue => issue.code === 'custom')?.message ?? 'Check the designation name and compensation fields.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      onSaved(await create(parsed.data));
    } catch (failure) {
      setError((failure as Error).message);
      setSaving(false);
    }
  }

  return <dialog className="viewer designation-template-dialog" ref={dialog} aria-labelledby="designation-template-title"
    onCancel={event => { event.preventDefault(); if (!saving) onCancel(); }}>
    <form className="record-form agreement-form" onSubmit={event => void save(event)}>
      <h2 id="designation-template-title">Add a designation template</h2>
      <label>Designation name<input value={name} onChange={event => setName(event.target.value)} maxLength={120}
        required placeholder="e.g. Regional Sales Lead"/></label>
      {!jioFiberOnly && <fieldset className="designation-pay-picker" disabled={saving}>
        <legend>How will this role be paid?</legend>
        <div>{payChoices.map(item => {
          const position = item.role === 'Sales Manager' && initialRole === 'Relationship Manager' ? initialRole : item.role;
          return <label key={item.role}>
            <input type="radio" name="designation-pay" checked={role === position} onChange={() => {
              setRole(position);
              setError('');
            }}/>
            <span>{item.label}</span>
          </label>;
        })}</div>
      </fieldset>}
      <AgreementCompensation role={role} amounts={amounts} templateOnly changeAmount={(key, value) =>
        setValues(previous => ({ ...previous, [role]: { ...amounts, [key]: value } }))}/>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="button primary" disabled={saving}>{saving ? 'Saving…' : 'Save designation template'}</button>
        <button type="button" className="button" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  </dialog>;
}

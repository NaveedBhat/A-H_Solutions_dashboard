import { PortalSelect } from './PortalSelect';
import { useId } from 'react';
import { SquareCheck, SquareX } from 'lucide-react';
import { formatMoney } from '../shared/domain';
import { jioFiberRetainerRole, jioFiberRetainerMonthlyPaise, type AgreementCompensation as Terms, type AgreementRole as Role, type ModuleInput } from '../shared/modules';
import { resolveAgreementMultiplierMetrics, resolveHRPayoutBreakdown } from '../documents/agreementTerms';
import { initialField, moduleCatalog } from './moduleCatalog';

export const compensationTemplates: Record<Role, { description: string; heading: string; fields: string[] }> = {
  'Project Manager': {
    description: 'Growth multiplier · Profit share above 1×', heading: 'Growth multiplier & profit share',
    fields: ['baseline', 'multiplier', 'target', 'profitShare', 'fallbackProfitPercent'],
  },
  'Relationship Manager': {
    description: 'Target multiplier · Calculated payout', heading: 'Target multiplier & calculated payout',
    fields: ['baseline', 'multiplier', 'targetGrossProfit', 'target', 'monthlyBase', 'fallback', 'profitShare', 'achievedPerformance'],
  },
  'Sales Manager': {
    description: 'Target multiplier · Calculated payout', heading: 'Target multiplier & calculated payout',
    fields: ['baseline', 'multiplier', 'target', 'monthlyBase', 'fallback', 'profitShare', 'achievedPerformance'],
  },
  'Full Stack Web Developer': {
    description: 'Fixed monthly salary · IT', heading: 'Fixed Monthly Salary & PF Breakdown',
    fields: ['basicSalary', 'hraAmount', 'specialAllowance', 'salaryTotal', 'pfTreatment'],
  },
  'HR / Talent Acquisition': {
    description: 'Per-candidate payout · 45-day eligibility', heading: 'Recruitment scope & candidate payouts',
    fields: ['recruitmentScope', 'privateRate', 'governmentRate', 'privateEligibleCount', 'governmentEligibleCount'],
  },
  [jioFiberRetainerRole]: {
    description: 'Performance-based payout · Work from home',
    heading: 'JioFiber Telecalling Target Compensation & Verification',
    fields: ['monthlyBase', 'monthlyActivationTarget'],
  },
  'Operation Head (Government Projects)': {
    description: 'Government projects · Monthly retainer', heading: 'Government project retainer',
    fields: ['monthlyBase'],
  },
};

const rupees = (amount: number) => '₹' + formatMoney(Math.round(amount * 100));
const compensation = moduleCatalog.agreements.fields.filter(field => !['employeeId', 'projectId', 'date', 'position'].includes(field.key));
const employeeOnly = ['achievedPerformance', 'privateEligibleCount', 'governmentEligibleCount'];

function visibleFields(role: Role, templateOnly: boolean) {
  return compensationTemplates[role].fields.filter(key => !templateOnly || !employeeOnly.includes(key));
}

export function compensationDefaults(role: Role, saved?: Terms) {
  return Object.fromEntries(compensation.map(field => {
    const { key } = field;
    if (key === 'basicSalary' && saved && saved.basicSalary === undefined && role === 'Full Stack Web Developer') {
      return [key, String(saved.hraAmount !== undefined || saved.specialAllowance !== undefined ? 0 : (saved.monthlyBase || 700_000) / 100)];
    }
    if (saved?.[key as keyof Terms] !== undefined) {
      if (key === 'profitShare' && role === 'Project Manager' && !saved.profitShare) return [key, '20'];
      return [key, String(initialField(field, saved))];
    }
    if (key === 'profitShare' && role === 'Project Manager') return [key, '20'];
    if (role === jioFiberRetainerRole && key === 'monthlyBase') return [key, String(jioFiberRetainerMonthlyPaise / 100)];
    if (role === jioFiberRetainerRole && key === 'monthlyActivationTarget') return [key, '390'];
    if (role === 'Relationship Manager' || role === 'Sales Manager') {
      if (key === 'monthlyBase') return [key, '20000'];
      if (key === 'multiplier') return [key, '2.5'];
    }
    return [key, String(initialField(field))];
  }));
}

export function collectCompensation(role: Role, amounts: Record<string, string>, templateOnly = false) {
  const visible = visibleFields(role, templateOnly);
  return Object.fromEntries(compensation.filter(field =>
    (!templateOnly || !employeeOnly.includes(field.key))
    && (!field.optional || visible.includes(field.key) || field.key === 'payoutNotes')
  ).map(field => {
    const value = amounts[field.key];
    if (field.type === 'money') return [field.key, value === '' && field.optional ? undefined : Math.round(Number(value) * 100)];
    if (field.type === 'number') return [field.key, value === '' && field.optional ? undefined : Number(value)];
    return [field.key, value];
  }));
}

export function AgreementCompensation({ role, amounts, changeAmount, templateOnly = false, teamLead = false }: {
  role: Role; amounts: Record<string, string>; changeAmount: (key: string, value: string) => void; templateOnly?: boolean; teamLead?: boolean;
}) {
  const headingId = useId();
  const government = role === 'Operation Head (Government Projects)';
  const developer = role === 'Full Stack Web Developer';
  const projectManager = role === 'Project Manager';
  const retainership = role === jioFiberRetainerRole;
  const targetPayout = role === 'Relationship Manager' || role === 'Sales Manager';
  const showTarget = projectManager || targetPayout;
  const template = compensationTemplates[role];
  const amount = (key: string) => amounts[key];
  const achieved = templateOnly ? '' : amount('achievedPerformance');
  const metrics = showTarget ? resolveAgreementMultiplierMetrics({
    agreementRole: role, salaryAmount: Number(amount('monthlyBase')), fallbackSalaryAmount: Number(amount('fallback')),
    baselineGrossProfit: Number(amount('baseline')), targetMultiplier: Number(amount('multiplier')),
    profitSharePercent: Number(amount('profitShare')),
    targetGrossProfit: role === 'Relationship Manager' ? Number(amount('targetGrossProfit')) : undefined,
    achievedPerformance: achieved === '' ? undefined : Number(achieved),
  }) : undefined;
  const salary = developer ? ['basicSalary', 'hraAmount', 'specialAllowance']
    .reduce((sum, key) => sum + Math.round(Number(amount(key)) * 100), 0) : 0;
  const recruitment = role === 'HR / Talent Acquisition' ? resolveHRPayoutBreakdown({
    hrProjectScope: amount('recruitmentScope') as ModuleInput<'agreements'>['recruitmentScope'],
    hrPrivatePayoutRate: Number(amount('privateRate')), hrGovPayoutRate: Number(amount('governmentRate')),
    hrPrivateEligibleCount: templateOnly ? undefined : Number(amount('privateEligibleCount')), hrGovEligibleCount: templateOnly ? undefined : Number(amount('governmentEligibleCount')),
  }) : undefined;

  function compensationField(key: string) {
    if (key === 'target' && metrics) return <label key={key}>{projectManager ? 'Target gross profit (INR)' : 'Required target (INR)'}
      <input value={String(metrics.targetGrossProfit)} readOnly/></label>;
    if (key === 'salaryTotal') return <div key={key} className="agreement-total agreement-salary-total agreement-wide" aria-live="polite">
      <div><strong>Total fixed monthly salary (auto-summed)</strong><span>₹{formatMoney(salary * 12)} / year</span></div>
      <strong>₹{formatMoney(salary)} <small>/ mo</small></strong>
    </div>;
    const field = compensation.find(item => item.key === key)!;
    const fieldLabel = key === 'monthlyBase' && government ? 'Base Retainer / Salary (INR, 0 if Profit-Only)'
      : key === 'monthlyBase' && retainership ? (teamLead ? 'Monthly payout at team target (INR)' : 'Target-Linked Monthly Compensation (INR)')
      : key === 'monthlyActivationTarget' && teamLead ? 'Monthly team activation target'
      : key === 'profitShare' && !projectManager ? 'Commission / profit share (%)'
      : key === 'monthlyBase' && metrics ? `Target payout at ${metrics.multiplierLabel} (INR)` : field.label;
    if (key === 'pfTreatment') return <fieldset className="agreement-role-picker agreement-pf-picker agreement-wide" key={key}>
      <legend>Provident Fund (PF) Applicability</legend><div>{['applicable', 'not applicable'].map(choice => <label key={choice}>
        <input type="radio" name="pfTreatment" checked={amount(key) === choice} onChange={() => changeAmount(key, choice)}/>
        {choice === 'applicable' ? <SquareCheck size={18} aria-hidden="true"/> : <SquareX size={18} aria-hidden="true"/>}
        <strong>{choice === 'applicable' ? 'Applicable' : 'Not Applicable'}</strong>
      </label>)}</div>
    </fieldset>;
    const FieldContainer = field.choices ? 'div' : 'label';
    return <FieldContainer key={key} className={field.choices ? 'portal-select-field' : undefined}>{fieldLabel}{field.choices
      ? <PortalSelect label={fieldLabel} value={amount(key)} onChange={value => changeAmount(key, value)}>
        {field.choices.map(choice => <option key={choice} value={choice}>{choice[0].toUpperCase() + choice.slice(1)}</option>)}
      </PortalSelect>
      : <input type="number" min={(templateOnly && key === 'baseline') || (retainership && key === 'monthlyBase') ? 0.01 : field.min} max={field.max ?? 1_000_000}
        step={field.type === 'money' || ['multiplier', 'profitShare', 'fallbackProfitPercent'].includes(key) ? .01 : 1}
        required={!field.optional || key === 'monthlyActivationTarget'} value={amount(key)} onChange={event => changeAmount(key, event.target.value)}
        placeholder={key === 'monthlyActivationTarget' ? 'e.g. 390, 290, etc.' : key === 'achievedPerformance' && metrics ? `Leave blank for the full target (${rupees(metrics.targetGrossProfit)})` : undefined}/>}
    </FieldContainer>;
  }

  const cardClass = ['agreement-card', developer && 'agreement-salary-card', retainership && 'agreement-retainership-card']
    .filter(Boolean).join(' ');
  return <section className={cardClass} aria-labelledby={headingId}>
        <h3 id={headingId}>{government ? 'Government Projects Compensation (Fixed 35% Share)' : teamLead ? 'JioFiber Team Lead Target Compensation & Verification' : template.heading}{developer && ' (No Multipliers)'}</h3>
        {projectManager && <div className="agreement-total"><strong>No fixed monthly salary</strong><span>Payout eligibility starts above the 1× baseline</span></div>}
        <div className="form-grid">{visibleFields(role, templateOnly).map(compensationField)}
          {government && <label>Net Profit Share (Fixed %)<input readOnly value="35% (Fixed — All Gov. Projects)"/></label>}
          {retainership && <div className="agreement-total agreement-wide"><div>
            <strong>{teamLead ? 'Verified team activation payout' : 'Verified activation payout'}</strong>
            <span>{teamLead
              ? 'Payment starts at 10 officially verified team activations. Payout is proportional up to the monthly team target, with ₹30 per verified team activation above it.'
              : 'Payment starts at 10 officially verified activations. Payout is proportional up to the monthly target, with ₹30 per verified activation above it.'}</span>
          </div></div>}
          {retainership && <div className="agreement-total agreement-wide"><div>
            <strong>Official Backend Report Rule & ZTP Enforcement</strong>
            <span>Only the official backend report received from the client/backend is valid for actual activation count; personal sheets are strictly for self-maintenance only. Fake onboarding or fake/AI screenshots trigger Zero Tolerance Policy (ZTP) with zero payout.</span>
          </div></div>}
          <label className="agreement-wide">{retainership ? 'Additional Engagement Notes (Optional)' : developer ? 'Salary / Remarks Note (Optional)' : projectManager ? 'Custom Payout Notes (Optional)' : 'Additional Compensation Notes (Optional)'}
            <textarea name="payoutNotes" value={amount('payoutNotes')} onChange={event => changeAmount('payoutNotes', event.target.value)} rows={developer ? 1 : 2} maxLength={900}
              placeholder={retainership ? 'e.g. Monthly cycle payout after official backend reconciliation'
                : developer ? 'e.g. Paid via bank transfer on the 5th of each month' : projectManager ? 'e.g. Monthly settlement post verification' : 'e.g. Conveyance or bonus note'}/>
          </label>
        </div>
        {metrics && <div className="agreement-total" aria-live="polite">
          <div><strong>{metrics.baselineDisplay} → {metrics.targetDisplay}</strong>{targetPayout && <span>
            Midpoint payout {rupees(metrics.midpointPayoutAmount)} · At or below 1× {rupees(metrics.fallbackSalaryAmount)}
          </span>}</div>
          {targetPayout && <strong>Calculated payout {rupees(metrics.calculatedPayoutAmount)}</strong>}
        </div>}
        {recruitment && !templateOnly && <div className="agreement-total" aria-live="polite">
          <div><strong>Total eligible candidate payout</strong><span>Calculated for the selected recruitment scope</span></div>
          <strong>{rupees(recruitment.totalCalculatedPayout)}</strong>
        </div>}
      </section>;
}

import { Agreement, HRProjectScope } from './agreementTypes';
import { jioFiberRetainerRole, jioFiberRetainerDesignation, jioFiberRetainerWorkMode } from '../shared/modules';
import { formatINR, formatLongDate } from './agreementFormat';

export interface AgreementClause {
  title: string;
  body: string;
}

export interface CompanyPolicyItem {
  heading: string;
  text: string;
}

export const JIOFIBER_RETAINER_POLICY: CompanyPolicyItem[] = [
  {
    heading: '1. Confidentiality & Non-Disclosure (NDA):',
    text: 'All company leads, customer contact numbers, JioFiber onboarding credentials, KYC documents, project payout terms, and internal trackers are strictly confidential and must never be leaked or shared during or after this retainership.',
  },
  {
    heading: '2. Official Backend Report Validity (Personal Sheet for Maintenance Only):',
    text: 'Only the official backend report received from the client/backend is valid for determining the actual activation count. Any personal sheet, Excel file, or report maintained by the employee/retainer is solely for their own maintenance/tracking and is NOT valid as the actual or payable activation count.',
  },
  {
    heading: '3. Code of Conduct & Supreme Court Legal Jurisdiction:',
    text: 'Retainer shall maintain professional telecalling etiquette, genuine customer consent, and ethical conduct at all times. This Agreement and any legal process or dispute fall strictly under the Supreme Court of India legal framework.',
  },
  {
    heading: '4. Work From Home Discipline & Authentic Daily Reporting:',
    text: 'Consistent daily telecalling hours, genuine customer follow-ups, and truthful status updates are mandatory. Absenteeism, unapproved call dodging, or false reporting impacts standing and eligibility.',
  },
  {
    heading: '5. Zero Tolerance Policy (ZTP), Goodwill Protection & INR 1,00,000 Claim:',
    text: "Any fake customer onboarding, fake/manipulated/AI screenshots, fabricated leads/details, or dishonest act harming A&H Solutions' goodwill, reputation, or client relationships triggers immediate Zero Tolerance Policy (ZTP)-resulting in zero payout, immediate termination, and a financial claim/penalty of up to INR 1,00,000.",
  },
  {
    heading: '6. Policy Compliance & Legal Enforcement:',
    text: 'Compliance with all Company policies, Jio project SOPs, and verification standards is a mandatory condition of retainership. Proven violations authorize immediate hold/forfeiture of dues and legal recovery up to INR 1,00,000 under applicable Indian law.',
  },
];

export const COMPANY_POLICY_POINTS: CompanyPolicyItem[] = [
  {
    heading: '1. Confidentiality & Non-Disclosure (NDA):',
    text: 'All company data, client/customer information, project financials, profit-sharing figures, operational methods, leads, and internal documents are strictly confidential. Sharing or leaking them outside authorized duties during or after association is strictly prohibited.',
  },
  {
    heading: '2. Data & System Security:',
    text: 'Employees/leads must use company data, sheets, portals, and communication channels responsibly and must never copy, export, misuse, or transfer internal databases or client records for personal or third-party gain.',
  },
  {
    heading: '3. Code of Conduct & Supreme Court Legal Process:',
    text: 'All personnel must maintain honesty, discipline, respectful communication, and ethical conduct across all client, team, and vendor interactions. The Code of Conduct and any legal process, dispute resolution, or governing terms fall under the Supreme Court of India legal framework.',
  },
  {
    heading: '4. Work Discipline, Attendance & Reporting:',
    text: 'Punctuality, active participation, timely updates, and accurate daily/weekly reporting are mandatory. Any false reporting, attendance manipulation, or negligence affects performance standing and payouts.',
  },
  {
    heading: '5. Financial & Asset Integrity:',
    text: 'No unauthorized commitments, side deals, expense inflation, or misuse of company funds, equipment, leads, or brand name (A&H Solutions) is permitted. All payouts and profit shares follow verified records and approved accounting rules.',
  },
  {
    heading: '6. Policy Compliance & Breach Action:',
    text: 'Adherence to all company policies and instructions is a core condition of association. Any material breach of policy, confidentiality, or code of conduct may result in immediate hold/forfeiture of pending unsettled discretionary payouts where permitted by law, termination of association, and legal action under the Supreme Court of India legal process.',
  },
];

export const FULL_STACK_ROLE_NAME = 'Full Stack Web Developer';
export const HR_TALENT_ROLE_NAME = 'HR / Talent Acquisition';
export const DEFAULT_HR_DESIGNATION = 'HR - Talent Acquisition';
export const DEFAULT_HR_PRIVATE_RATE = 50;
export const DEFAULT_HR_GOV_RATE = 150;

export const HR_PROJECT_SCOPE_OPTIONS: {
  value: HRProjectScope;
  label: string;
  shortLabel: string;
  projectTitle: string;
  description: string;
}[] = [
  {
    value: 'both',
    label: 'Private & Government (Both)',
    shortLabel: 'Private & Gov. (Both)',
    projectTitle: 'Hiring & Recruitment — Private & Government (Both)',
    description: 'Includes both Private & Government hiring payouts',
  },
  {
    value: 'private',
    label: 'Private Only',
    shortLabel: 'Private Only',
    projectTitle: 'Hiring & Recruitment — Private Projects Only',
    description: 'Applicable to Private project hiring only',
  },
  {
    value: 'government',
    label: 'Government Only',
    shortLabel: 'Government Only',
    projectTitle: 'Hiring & Recruitment — Government Projects Only',
    description: 'Applicable to Government project hiring only',
  },
];

export function formatHRProjectScopeLabel(
  scope?: HRProjectScope | string
): string {
  if (scope === 'private') return 'Private Only';
  if (scope === 'government') return 'Government Only';
  return 'Private & Government (Both)';
}

export function getHRProjectScopeTitle(
  scope?: HRProjectScope | string
): string {
  const match = HR_PROJECT_SCOPE_OPTIONS.find((o) => o.value === scope);
  return match ? match.projectTitle : HR_PROJECT_SCOPE_OPTIONS[0].projectTitle;
}

export function isFullStackDeveloperAgreement(
  agreement: Pick<Agreement, 'agreementCategory' | 'agreementRole'>
): boolean {
  return (
    agreement.agreementCategory !== 'government' &&
    agreement.agreementRole === FULL_STACK_ROLE_NAME
  );
}

export function isHRTalentAgreement(
  agreement: Pick<Agreement, 'agreementCategory' | 'agreementRole'>
): boolean {
  return (
    agreement.agreementCategory !== 'government' &&
    agreement.agreementRole === HR_TALENT_ROLE_NAME
  );
}

export const HR_COMPANY_POLICY_POINTS: CompanyPolicyItem[] = [
  {
    heading: '1. Confidentiality & Non-Disclosure (NDA):',
    text: 'All company records, candidate resumes/KYC data, interview notes, client/project requirements, hiring targets, payout rates, and internal documents are strictly confidential. Sharing, disclosing, or leaking them outside authorized duties during or after association is strictly prohibited.',
  },
  {
    heading: '2. Data/Code Security & Recruitment Database Protection:',
    text: 'All internal portals, candidate trackers, spreadsheets, scripts/tools, and communication channels must be used strictly for authorized A&H Solutions operations. Recruiter/HR personnel must never copy, export, sell, misuse, or transfer candidate databases, contact lists, or client records for personal or third-party gain.',
  },
  {
    heading: '3. Code of Conduct & Supreme Court Legal Jurisdiction:',
    text: 'All personnel must maintain honesty, transparency, fair hiring practices, discipline, respectful communication, and zero unauthorized fee collection from candidates. The Code of Conduct and any legal process, dispute resolution, or governing terms fall strictly under the Supreme Court of India legal framework.',
  },
  {
    heading: '4. Work Discipline, Active Coordination & Monthly Reporting:',
    text: 'Punctuality, active hiring coordination, timely status updates, and accurate monthly candidate selection/45-day completion reports are mandatory. Submitting fake entries, duplicate profiles, manipulated joining dates, or misrepresenting job terms affects standing and disqualifies payouts.',
  },
  {
    heading: '5. Financial & Asset Integrity:',
    text: 'No unauthorized hiring commitments, salary promises, side deals, candidate fee demands, expense inflation, or misuse of company funds, assets, or brand name (A&H Solutions) is permitted. All per-candidate payouts strictly follow verified attendance, selection, and accounting records.',
  },
  {
    heading: '6. Policy Compliance & Breach Action:',
    text: 'Adherence to all company policies and legal instructions is a core condition of association. Any material breach of confidentiality, data security, candidate ethics, or code of conduct may result in immediate hold/forfeiture of pending unsettled payouts where permitted by law, termination of association, and legal action under the Supreme Court of India legal process.',
  },
];

export interface HRPayoutBreakdown {
  scope: HRProjectScope;
  scopeLabel: string;
  shortScopeLabel: string;
  includesPrivate: boolean;
  includesGovernment: boolean;
  privateRate: number;
  govRate: number;
  privateCount: number;
  govCount: number;
  privateTotal: number;
  govTotal: number;
  totalEligibleCandidates: number;
  totalCalculatedPayout: number;
  hasCandidateCounts: boolean;
  designation: string;
  rateSummaryShort: string;
  rateSummaryFull: string;
}

export function resolveHRPayoutBreakdown(
  agreement: Pick<
    Agreement,
    | 'hrProjectScope'
    | 'hrPrivatePayoutRate'
    | 'hrGovPayoutRate'
    | 'hrPrivateEligibleCount'
    | 'hrGovEligibleCount'
    | 'designation'
  >
): HRPayoutBreakdown {
  const scope: HRProjectScope =
    agreement.hrProjectScope === 'private' ||
    agreement.hrProjectScope === 'government'
      ? agreement.hrProjectScope
      : 'both';
  const includesPrivate = scope === 'both' || scope === 'private';
  const includesGovernment = scope === 'both' || scope === 'government';

  const privateRate =
    typeof agreement.hrPrivatePayoutRate === 'number' &&
    Number.isFinite(agreement.hrPrivatePayoutRate) &&
    agreement.hrPrivatePayoutRate >= 0
      ? Math.round(agreement.hrPrivatePayoutRate)
      : DEFAULT_HR_PRIVATE_RATE;
  const govRate =
    typeof agreement.hrGovPayoutRate === 'number' &&
    Number.isFinite(agreement.hrGovPayoutRate) &&
    agreement.hrGovPayoutRate >= 0
      ? Math.round(agreement.hrGovPayoutRate)
      : DEFAULT_HR_GOV_RATE;

  const privateCount = includesPrivate
    ? Math.max(0, Math.round(Number(agreement.hrPrivateEligibleCount) || 0))
    : 0;
  const govCount = includesGovernment
    ? Math.max(0, Math.round(Number(agreement.hrGovEligibleCount) || 0))
    : 0;

  const privateTotal = includesPrivate ? privateCount * privateRate : 0;
  const govTotal = includesGovernment ? govCount * govRate : 0;
  const totalEligibleCandidates = privateCount + govCount;
  const totalCalculatedPayout = privateTotal + govTotal;
  const hasCandidateCounts = totalEligibleCandidates > 0;

  const scopeLabel = formatHRProjectScopeLabel(scope);
  const shortScopeLabel =
    scope === 'both'
      ? 'Private & Gov. (Both)'
      : scope === 'private'
      ? 'Private Only'
      : 'Government Only';

  const rateSummaryShort =
    scope === 'both'
      ? `Pvt ${formatINR(privateRate)} · Gov ${formatINR(govRate)}`
      : scope === 'private'
      ? `${formatINR(privateRate)} / Candidate (Pvt)`
      : `${formatINR(govRate)} / Candidate (Gov)`;

  const rateSummaryFull =
    scope === 'both'
      ? `Private Projects: ${formatINR(privateRate)} per selected candidate | Government Projects: ${formatINR(govRate)} per selected candidate`
      : scope === 'private'
      ? `Private Projects: ${formatINR(privateRate)} per selected candidate (Private Only scope)`
      : `Government Projects: ${formatINR(govRate)} per selected candidate (Government Only scope)`;

  return {
    scope,
    scopeLabel,
    shortScopeLabel,
    includesPrivate,
    includesGovernment,
    privateRate,
    govRate,
    privateCount,
    govCount,
    privateTotal,
    govTotal,
    totalEligibleCandidates,
    totalCalculatedPayout,
    hasCandidateCounts,
    designation: agreement.designation?.trim() || DEFAULT_HR_DESIGNATION,
    rateSummaryShort,
    rateSummaryFull,
  };
}

export const IT_COMPANY_POLICY_POINTS: CompanyPolicyItem[] = [
  {
    heading: '1. Confidentiality & Non-Disclosure (NDA):',
    text: 'All company source code, repositories, API keys, credentials, architectures, client/customer data, project financials, internal dashboards, and documents are strictly confidential. Sharing, disclosing, or leaking them outside authorized duties during or after association is strictly prohibited.',
  },
  {
    heading: '2. Data/Code Security & Intellectual Property (IP) Ownership:',
    text: 'All websites, web applications, dashboards, source code, UI designs, scripts, and databases created or maintained during association are the exclusive Intellectual Property (IP) of A&H Solutions. Employees must safeguard repositories, hosting panels, and portals and never copy, reuse, export, or transfer company code or data for personal or third-party gain.',
  },
  {
    heading: '3. Code of Conduct & Supreme Court Legal Process:',
    text: 'All personnel must maintain honesty, discipline, respectful communication, and ethical conduct across all internal, client, and vendor interactions. The Code of Conduct and any legal process, dispute resolution, or governing terms fall under the Supreme Court of India legal framework.',
  },
  {
    heading: '4. Work Discipline, Attendance & Technical Reporting:',
    text: 'Punctuality, responsiveness to live bugs or downtime alerts, clean version-controlled commits, and accurate task/progress updates are mandatory. Unauthorized negligence, falsified status reports, or delayed incident response impacts performance standing.',
  },
  {
    heading: '5. Financial & Asset Integrity:',
    text: 'No unauthorized third-party commitments, paid subscriptions, side deals, expense inflation, or misuse of company funds, cloud infrastructure, domains, devices, or brand name (A&H Solutions) is permitted. All compensation follows verified attendance and approved payroll records.',
  },
  {
    heading: '6. Policy Compliance & Breach Action:',
    text: 'Adherence to all company policies and technical instructions is a core condition of employment. Any material breach of confidentiality, IP ownership, code/data security, or code of conduct may result in immediate revocation of system access, hold/forfeiture of unsettled discretionary payouts where permitted by law, termination, and legal action under the Supreme Court of India legal process.',
  },
];

export interface FixedSalaryBreakdown {
  basicSalary: number;
  hraAmount: number;
  specialAllowance: number;
  totalMonthlySalary: number;
  annualizedSalary: number;
  pfApplicable: boolean;
  designation: string;
  department: string;
}

export function resolveFixedSalaryBreakdown(
  agreement: Pick<
    Agreement,
    | 'salaryAmount'
    | 'basicSalary'
    | 'hraAmount'
    | 'specialAllowance'
    | 'pfApplicable'
    | 'designation'
    | 'department'
  >
): FixedSalaryBreakdown {
  const hasExplicitSplit =
    typeof agreement.basicSalary === 'number' ||
    typeof agreement.hraAmount === 'number' ||
    typeof agreement.specialAllowance === 'number';

  const toPaise = (amount: number) => Math.max(0, Math.round(amount * 100));
  const basic = toPaise(hasExplicitSplit ? Number(agreement.basicSalary) || 0 : Number(agreement.salaryAmount) || 7000);
  const housing = toPaise(Number(agreement.hraAmount) || 0);
  const special = toPaise(Number(agreement.specialAllowance) || 0);
  const total = basic + housing + special;

  return {
    basicSalary: basic / 100,
    hraAmount: housing / 100,
    specialAllowance: special / 100,
    totalMonthlySalary: total / 100,
    annualizedSalary: total * 12 / 100,
    pfApplicable: Boolean(agreement.pfApplicable),
    designation: agreement.designation?.trim() || 'Software Engineer',
    department: agreement.department?.trim() || 'IT',
  };
}

export interface ProjectManagerMultiplierMetrics {
  mode: 'profit-share' | 'target-salary';
  baselineGrossProfit: number;
  multiplier: number;
  multiplierLabel: string;
  targetGrossProfit: number;
  targetProfitSharePercent: number;
  fallbackProfitPercent: number;
  targetPayoutAmount: number;
  fallbackSalaryAmount: number;
  achievedPerformance?: number;
  calculatedPayoutAmount: number;
  midpointSalesAmount: number;
  midpointPayoutAmount: number;
  baselineDisplay: string;
  targetDisplay: string;
}

export interface AgreementTemplateContent {
  documentHeadingLeft: string;
  documentHeadingRight: string;
  documentSubtitle: string;
  openingParagraph: string;
  page1Clauses: AgreementClause[];
  companyPolicyTitle: string;
  companyPolicyPoints: CompanyPolicyItem[];
  payoutProcessTitle: string;
  payoutProcessParagraphs: string[];
  acknowledgementParagraph: string;
  compensationSummaryLabel: string;
  profitShareSummaryLabel: string;
  multiplierMetrics?: ProjectManagerMultiplierMetrics;
  fixedSalaryBreakdown?: FixedSalaryBreakdown;
  hrPayoutBreakdown?: HRPayoutBreakdown;
}

export const DEFAULT_BASELINE_GROSS_PROFIT = 100000;
export const DEFAULT_TARGET_MULTIPLIER = 2;

export function parseGrowthMultiplier(raw: string | number | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.min(100, raw) : DEFAULT_TARGET_MULTIPLIER;
  }
  if (!raw) return DEFAULT_TARGET_MULTIPLIER;
  const cleaned = String(raw).replace(/x/gi, '').replace(/[^0-9.]/g, '').trim();
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TARGET_MULTIPLIER;
  return Math.min(100, Number(parsed.toFixed(2)));
}

export function formatMultiplierLabel(multiplier: number | undefined): string {
  const safe =
    typeof multiplier === 'number' && Number.isFinite(multiplier) && multiplier > 0
      ? Number(multiplier.toFixed(2))
      : DEFAULT_TARGET_MULTIPLIER;
  return `${safe}x`;
}

export function computeScaledMultiplierPayout(
  achieved: number,
  baseline: number,
  requiredTarget: number,
  targetPayout: number,
  fallbackSalary = 0
): number {
  const safeTargetPayout = Math.max(0, Math.round(targetPayout));
  const safeFallback = Math.max(0, Math.round(fallbackSalary));
  if (achieved <= baseline) return safeFallback;
  if (requiredTarget <= baseline || achieved >= requiredTarget) {
    return safeTargetPayout;
  }
  const progress = (achieved - baseline) / (requiredTarget - baseline);
  return Math.round(
    safeFallback + progress * Math.max(0, safeTargetPayout - safeFallback)
  );
}

export function resolveAgreementMultiplierMetrics(
  agreement: Pick<
    Agreement,
    | 'agreementRole'
    | 'salaryAmount'
    | 'fallbackSalaryAmount'
    | 'baselineGrossProfit'
    | 'targetMultiplier'
    | 'targetGrossProfit'
    | 'achievedPerformance'
    | 'profitSharePercent'
    | 'fallbackProfitPercent'
  >
): ProjectManagerMultiplierMetrics {
  const isProjectManager = agreement.agreementRole === 'Project Manager';
  const baselineGrossProfit =
    typeof agreement.baselineGrossProfit === 'number' &&
    agreement.baselineGrossProfit > 0
      ? Math.round(agreement.baselineGrossProfit)
      : DEFAULT_BASELINE_GROSS_PROFIT;

  const multiplier = parseGrowthMultiplier(agreement.targetMultiplier);
  const multiplierLabel = formatMultiplierLabel(multiplier);

  const computedTarget = Math.round(baselineGrossProfit * multiplier);
  const targetGrossProfit =
    typeof agreement.targetGrossProfit === 'number' &&
    agreement.targetGrossProfit > 0
      ? Math.round(agreement.targetGrossProfit)
      : computedTarget;

  const targetProfitSharePercent = isProjectManager
    ? Number(agreement.profitSharePercent) > 0
      ? Number(agreement.profitSharePercent)
      : 20
    : Math.max(0, Number(agreement.profitSharePercent) || 0);
  const fallbackProfitPercent = Number(agreement.fallbackProfitPercent ?? 15);

  const targetPayoutAmount = Math.max(0, Math.round(Number(agreement.salaryAmount) || 0));
  const fallbackSalaryAmount = Math.max(
    0,
    Math.round(Number(agreement.fallbackSalaryAmount) || 0)
  );
  const achievedPerformance =
    typeof agreement.achievedPerformance === 'number' &&
    agreement.achievedPerformance >= 0
      ? Math.round(agreement.achievedPerformance)
      : undefined;

  const calculatedPayoutAmount = achievedPerformance !== undefined
    ? computeScaledMultiplierPayout(
        achievedPerformance,
        baselineGrossProfit,
        targetGrossProfit,
        targetPayoutAmount,
        fallbackSalaryAmount
      )
    : targetPayoutAmount;

  const midpointSalesAmount = Math.round((baselineGrossProfit + targetGrossProfit) / 2);
  const midpointPayoutAmount = computeScaledMultiplierPayout(
    midpointSalesAmount,
    baselineGrossProfit,
    targetGrossProfit,
    targetPayoutAmount,
    fallbackSalaryAmount
  );

  return {
    mode: isProjectManager ? 'profit-share' : 'target-salary',
    baselineGrossProfit,
    multiplier,
    multiplierLabel,
    targetGrossProfit,
    targetProfitSharePercent,
    fallbackProfitPercent,
    targetPayoutAmount,
    fallbackSalaryAmount,
    ...(achievedPerformance !== undefined ? { achievedPerformance } : {}),
    calculatedPayoutAmount,
    midpointSalesAmount,
    midpointPayoutAmount,
    baselineDisplay: `1x = ${formatINR(baselineGrossProfit)}`,
    targetDisplay: `${multiplierLabel} = ${formatINR(targetGrossProfit)}`,
  };
}

export function resolveProjectManagerMetrics(
  agreement: Pick<
    Agreement,
    | 'agreementRole'
    | 'salaryAmount'
    | 'fallbackSalaryAmount'
    | 'baselineGrossProfit'
    | 'targetMultiplier'
    | 'targetGrossProfit'
    | 'achievedPerformance'
    | 'profitSharePercent'
    | 'fallbackProfitPercent'
  >
): ProjectManagerMultiplierMetrics {
  return resolveAgreementMultiplierMetrics(agreement);
}

export function formatSalarySummary(agreement: Agreement): string {
  if (isHRTalentAgreement(agreement)) {
    const hr = resolveHRPayoutBreakdown(agreement);
    return hr.hasCandidateCounts
      ? `${formatINR(hr.totalCalculatedPayout)} (${hr.totalEligibleCandidates} eligible · ${hr.rateSummaryShort})`
      : `Per-Candidate Payout (${hr.rateSummaryShort})`;
  }
  if (isFullStackDeveloperAgreement(agreement)) {
    const fixed = resolveFixedSalaryBreakdown(agreement);
    return `${formatINR(fixed.totalMonthlySalary)} / month (Fixed Monthly Salary)`;
  }
  if (
    agreement.agreementCategory !== 'government' &&
    agreement.agreementRole === 'Project Manager'
  ) {
    return agreement.salaryNotes?.trim()
      ? `No Fixed Monthly Salary (${agreement.salaryNotes.trim()})`
      : 'No Fixed Monthly Salary (1x-Onward Net Profit Share)';
  }
  const amt = Number(agreement.salaryAmount) || 0;
  if (agreement.agreementCategory !== 'government') {
    const metrics = resolveAgreementMultiplierMetrics(agreement);
    if (amt > 0) {
      return `${formatINR(metrics.calculatedPayoutAmount)} at ${metrics.achievedPerformance !== undefined ? formatINR(metrics.achievedPerformance) : metrics.multiplierLabel} Target${metrics.fallbackSalaryAmount > 0 ? ` (Fallback: ${formatINR(metrics.fallbackSalaryAmount)})` : ''}`;
    }
  }
  if (amt > 0) {
    return `${formatINR(amt)} / month${agreement.salaryNotes ? ` (${agreement.salaryNotes})` : ''}`;
  }
  if (agreement.salaryNotes?.trim()) {
    return agreement.salaryNotes.trim();
  }
  return agreement.agreementCategory === 'government'
    ? 'Net Profit Share Model (No Fixed Base)'
    : 'Performance & Multiplier Linked';
}

export function formatProfitShareSummary(agreement: Agreement): string {
  if (isHRTalentAgreement(agreement)) {
    const hr = resolveHRPayoutBreakdown(agreement);
    return `${hr.shortScopeLabel} · 45-Day Active Completion Rule`;
  }
  if (isFullStackDeveloperAgreement(agreement)) {
    const fixed = resolveFixedSalaryBreakdown(agreement);
    return `Fixed Salary Only · PF: ${fixed.pfApplicable ? 'Applicable' : 'Not Applicable'}`;
  }
  if (agreement.agreementCategory === 'government') {
    return 'Fixed 35% Net Profit Share (All Gov. Projects)';
  }
  const metrics = resolveAgreementMultiplierMetrics(agreement);
  if (agreement.agreementRole === 'Project Manager') {
    return `Up to ${metrics.targetProfitSharePercent}% (${metrics.multiplierLabel} Target) / ${metrics.fallbackProfitPercent}% Fallback`;
  }
  const pct = Number(agreement.profitSharePercent) || 0;
  const payoutStr =
    metrics.targetPayoutAmount > 0
      ? `${formatINR(metrics.calculatedPayoutAmount)} (${metrics.multiplierLabel})`
      : '';
  if (pct > 0 && payoutStr) {
    return `${payoutStr} + ${pct}% Comm. / Profit Share`;
  }
  if (payoutStr) {
    return `${payoutStr} · ${metrics.baselineDisplay} → ${metrics.targetDisplay}`;
  }
  return `${pct}% Commission / Net Profit Share`;
}

export function getAgreementTemplate(
  agreement: Agreement,
  wordingValue: (tag: string, value: string) => string = (_tag, value) => value,
): AgreementTemplateContent {
  const projectLabel =
    agreement.projectName ||
    (agreement.agreementCategory === 'government'
      ? 'All Government Projects (A&H Solutions)'
      : 'Jio Fiber');
  const joinedFormatted = formatLongDate(agreement.joiningDate);
  const issuedFormatted = formatLongDate(agreement.issueDate);
  if (agreement.agreementRole === jioFiberRetainerRole) {
    const name = wordingValue('employeeName', agreement.employeeName);
    const designation = wordingValue('designation', agreement.designation || jioFiberRetainerDesignation);
    const project = wordingValue('project', projectLabel);
    const reference = wordingValue('agreementReference', agreement.agreementReference ?? '');
    const workMode = wordingValue('workMode', jioFiberRetainerWorkMode);
    const pay = wordingValue('targetPayout', formatINR(agreement.salaryAmount));
    const target = wordingValue('monthlyActivationTarget', (agreement.monthlyActivationTarget ?? 0).toLocaleString('en-IN'));
    return {
      documentHeadingLeft: 'RETAINERSHIP AGREEMENT', documentHeadingRight: 'JIOFIBER TELECALLING',
      documentSubtitle: 'A&H Solutions • Project Engagement Terms',
      openingParagraph: `This Retainership Agreement ("Agreement") is issued on ${wordingValue('issueDate', issuedFormatted)} between A&H Solutions (Srinagar, Jammu & Kashmir, India) and ${name} (Agreement Ref. No.: ${reference}), effective from Date of Joining ${wordingValue('joiningDate', joinedFormatted)}, engaging you as ${designation} for the ${project} (${workMode}) with a target-linked monthly compensation of ${pay} upon achieving ${target} valid client/backend-verified activations.`,
      page1Clauses: [
        {
          title: '1. Project Engagement, Work From Home & Monthly Target Structure',
          body: `You are engaged on a retainership basis as ${designation} under ${project} (${workMode}). Your target-linked monthly compensation is ${pay} upon achieving ${target} valid client/backend-verified activations within the monthly billing cycle, executed strictly with authentic customer consent and verified lead hygiene.`,
        },
        {
          title: '2. Official Client/Backend Report Policy (Personal Sheet for Maintenance Only)',
          body: 'Only the official backend report received from the client/backend is valid for determining the actual activation count. Any personal sheet, Excel tracker, call log screenshot, or self-maintained report kept by the employee/retainer is strictly for their own personal maintenance and self-tracking only and is NOT valid as the actual or payable activation count.',
        },
        {
          title: '3. Zero Tolerance Policy (ZTP), Goodwill Protection & INR 1,00,000 Claim / Penalty',
          body: "Any fake customer onboarding, fake/manipulated/AI screenshots, fabricated leads or subscriber details, false reporting, or any fraudulent/dishonest act during the activation process that harms A&H Solutions' goodwill, reputation, or client/partner relationships triggers immediate Zero Tolerance Policy (ZTP) action. Under ZTP for such proven violations, NO payout or compensation shall be payable for the affected/fraudulent activity, and A&H Solutions reserves the full right to raise a financial claim / penalty of up to INR 1,00,000 (Rupees One Lakh) against the defaulting individual for damages, client escalations, and goodwill/operational loss in accordance with applicable law.",
        },
      ],
      companyPolicyTitle: 'COMPANY POLICY:', companyPolicyPoints: JIOFIBER_RETAINER_POLICY,
      payoutProcessTitle: 'OFFICIAL BACKEND VERIFICATION, ZTP & SETTLEMENT TERMS',
      payoutProcessParagraphs: [
        '1. Sole Reliance on Official Client/Backend Report: Actual and payable activation counts are governed strictly and exclusively by the official backend report received from the client/backend. Any personal sheet/report maintained by the employee/retainer is solely for personal maintenance and holds zero validity for actual activation count or payout settlement.',
        "2. Zero Tolerance Policy & INR 1,00,000 Recovery Right: Any detected fake onboarding, AI/manipulated screenshot, fabricated customer entry, or conduct damaging A&H Solutions' brand goodwill results in immediate termination under ZTP, complete forfeiture of affected/pending payouts, and Company right to pursue recovery of up to INR 1,00,000 (Rupees One Lakh) for client escalation, damages, and goodwill loss under Indian law.",
      ],
      acknowledgementParagraph: `Retainer Acceptance Declaration: I, ${name}, confirm that I have read, understood, and voluntarily accept this JioFiber Telecalling Retainership Agreement (${pay} target-linked monthly compensation for ${target} valid client/backend-verified activations, ${workMode}). I expressly agree that any personal sheet/report maintained by me is solely for my own maintenance and is NOT valid for actual count, as only the official backend report received from the client/backend is valid, and I accept the Zero Tolerance Policy (ZTP) including zero payout and liability up to INR 1,00,000 for fake onboarding, fake/AI screenshots, or goodwill damage.`,
      compensationSummaryLabel: pay, profitShareSummaryLabel: '',
    };
  }

  const salaryText = formatSalarySummary(agreement);
  const pct = Number(agreement.profitSharePercent) || 0;
  const notes = agreement.salaryNotes?.trim();
  const additionalNotes = notes ? ` Additional Notes: ${notes}${/[.!?]$/.test(notes) ? '' : '.'}` : '';


  if (agreement.agreementCategory === 'government') {
    const baseSalaryClause =
      agreement.salaryAmount > 0
        ? ` alongside a fixed monthly base retainer of ${formatINR(agreement.salaryAmount)}/month`
        : '';

    return {
      documentHeadingLeft: 'GOVERNMENT PROJECTS',
      documentHeadingRight: 'EXECUTIVE AGREEMENT',
      documentSubtitle: `${projectLabel.toUpperCase()} — ${agreement.agreementRole.toUpperCase()}`,
      openingParagraph: `This Executive Agreement ("Agreement") is executed on ${wordingValue('issueDate', issuedFormatted)} between A&H Solutions (Srinagar, Jammu & Kashmir, India) and ${wordingValue('employeeName', agreement.employeeName)} (Employee ID: ${wordingValue('employeeCode', agreement.employeeId)}), effective from ${wordingValue('joiningDate', joinedFormatted)}, governing appointment as ${wordingValue('position', agreement.agreementRole)} across ${wordingValue('project', projectLabel)}.`,
      page1Clauses: [
        {
          title: '1. Terms, Fixed 35% Net Profit Share & NO Probation Period',
          body: `You are entitled to a fixed 35% Net Profit Share across all Government Projects handled by A&H Solutions${wordingValue('governmentRetainerTerms', baseSalaryClause)}, calculated strictly after deducting direct project expenses, project staff/field salaries, vendor outlays, internal Company administrative costs, and statutory deductions. This engagement carries NO probation period—there is no probation lock-in, no probation salary deduction, and no probation-based termination clause.`,
        },
        {
          title: '2. Core Leadership & Operational Responsibilities',
          body: `Your mandate spans all Government Projects operated by A&H Solutions, including: (a) manpower planning and territory allocation; (b) project cost, resource, budget, and timeline estimation; (c) hiring coordination and candidate onboarding with HR/Management; (d) daily team supervision, SLA compliance, and milestone execution; and (e) transparent financial, operational, and progress reporting directly to the Founder & Director.`,
        },
      ],
      companyPolicyTitle: 'COMPANY POLICY',
      companyPolicyPoints: COMPANY_POLICY_POINTS,
      payoutProcessTitle: 'Net Profit Calculation & Payout Process (Fixed 35%)',
      payoutProcessParagraphs: [
        `1. Project Revenue & Cost Accounting: Upon receipt of verified Government Project billing/milestone payments, A&H Solutions prepares a transparent Project Statement deducting: (i) direct project execution & material/vendor expenses, (ii) assigned staff & field team salaries/incentives, (iii) internal Company administrative/operational costs, and (iv) applicable statutory taxes or recoveries.`,
        `2. Fixed 35% Share Disbursement: Thirty-five percent (35%) of the resulting verified Net Project Profit is credited to ${wordingValue('employeeName', agreement.employeeName)} per approved project/monthly settlement cycle${wordingValue('governmentRetainerNote', agreement.salaryAmount > 0 ? ` (in addition to ${formatINR(agreement.salaryAmount)}/month base retainer)` : '')}, subject to standard TDS/statutory compliance.`,
      ],
      acknowledgementParagraph: `By signing below, I, ${wordingValue('employeeName', agreement.employeeName)}, confirm that I have read, understood, and voluntarily accept all terms of this Government Projects Executive Agreement—including the Fixed 35% Net Profit Share across all Government Projects, NO probation period, leadership responsibilities, and the A&H Solutions Company Policy.`,
      compensationSummaryLabel: salaryText,
      profitShareSummaryLabel: 'Fixed 35% Net Profit Share (No Probation)',
    };
  }

  // Full Stack Web Developer (Software Engineer - IT) — Direct Fixed Monthly Salary (Zero Multipliers)
  if (isFullStackDeveloperAgreement(agreement)) {
    const fixed = resolveFixedSalaryBreakdown(agreement);
    const totalStr = formatINR(fixed.totalMonthlySalary);

    return {
      documentHeadingLeft: 'FULL STACK WEB',
      documentHeadingRight: 'DEVELOPER AGREEMENT',
      documentSubtitle: `${fixed.designation.toUpperCase()} (${fixed.department.toUpperCase()}) — FIXED MONTHLY SALARY AGREEMENT`,
      openingParagraph: `This Employment & Technical Service Agreement ("Agreement") is entered into on ${wordingValue('issueDate', issuedFormatted)} between A&H Solutions (Srinagar, Jammu & Kashmir, India) and ${wordingValue('employeeName', agreement.employeeName)} (Employee ID: ${wordingValue('employeeCode', agreement.employeeId)}), effective from ${wordingValue('joiningDate', joinedFormatted)}, confirming your appointment as Full Stack Web Developer (Designation: ${wordingValue('designation', fixed.designation)}, Department: ${wordingValue('department', fixed.department)}) on a direct fixed monthly salary of ${wordingValue('monthlySalary', totalStr)} per month.`,
      fixedSalaryBreakdown: fixed,
      page1Clauses: [
        {
          title: '1. Core Scope of Work - Full Stack Development & Maintenance',
          body: `You are responsible for end-to-end development, deployment, and proper ongoing maintenance of A&H Solutions' websites, web applications, and internal operational dashboards-covering frontend interfaces, backend logic/APIs, database integrity, responsive UI/UX quality, hosting configuration, routine backups, and security upkeep across assigned systems (${wordingValue('technicalScope', agreement.technicalScope || projectLabel)}).`,
        },
        {
          title: '2. On-Demand Bug, Error & Glitch Resolution Workflow',
          body: `Whenever any bug, technical error, broken workflow, downtime, or glitch occurs across any company website, software platform, or internal dashboard, you are responsible for promptly diagnosing the root cause, deploying tested fixes, verifying stability, and maintaining uninterrupted uptime in real time with timely status updates to management.`,
        },
        {
          title: '3. Initial Phase Workload & Strictly Technical Mandate (No Unrelated Tasks)',
          body: `During the initial phase of employment, your workload is moderate and strictly limited to assigned IT, website, web application, and dashboard development and maintenance responsibilities. No unrelated non-technical field visits, door-to-door work, or sales/marketing target tasks shall be assigned under this technical engagement.`,
        },
        {
          title: '4. Future Role Growth, Senior Upgrade & Compensation Revision',
          body: `This appointment operates on a direct fixed monthly salary of ${wordingValue('monthlySalary', totalStr)}/month (no sales multipliers or profit-sharing slabs). As A&H Solutions' projects and technical operations scale up over time, based on consistent performance, code reliability, and capability, the Company will upgrade/convert your role into a higher/senior technical position handling broader end-to-end systems with formally revised compensation terms.`,
        },
      ],
      companyPolicyTitle: 'COMPANY POLICY',
      companyPolicyPoints: IT_COMPANY_POLICY_POINTS,
      payoutProcessTitle: 'Fixed Monthly Salary Disbursement & Terms',
      payoutProcessParagraphs: [
        `Your total fixed monthly compensation of ${wordingValue('monthlySalary', totalStr)} (${wordingValue('annualSalary', formatINR(fixed.annualizedSalary))}/year) is structured as itemized in the breakdown table above-free of any target multipliers or sales commission thresholds. Salaries are processed monthly upon standard attendance verification and approved payroll cycle, with Provident Fund (PF) marked as ${wordingValue('providentFund', fixed.pfApplicable ? 'Applicable' : 'Not Applicable')}.${wordingValue('payoutNotes', additionalNotes)}`,
      ],
      acknowledgementParagraph: `Employee Acceptance Declaration: I, ${wordingValue('employeeName', agreement.employeeName)}, hereby confirm that I have carefully read, understood, and voluntarily accept all terms, technical responsibilities, on-demand bug-fix expectations, the direct fixed monthly salary of ${wordingValue('monthlySalary', totalStr)} (PF: ${wordingValue('providentFund', fixed.pfApplicable ? 'Applicable' : 'Not Applicable')}), IP ownership, and the 6-Point Company Policy governed under the Supreme Court of India legal framework.`,
      compensationSummaryLabel: `${totalStr} / month (Fixed)`,
      profitShareSummaryLabel: 'Not Applicable (Fixed Monthly Salary)',
    };
  }

  // HR / Talent Acquisition — Per-Candidate Recruitment Payout (Selection + 45-Day Active Completion Rule)
  if (isHRTalentAgreement(agreement)) {
    const hr = resolveHRPayoutBreakdown(agreement);
    const scopeRatesClause =
      hr.scope === 'both'
        ? `Private Projects at ${formatINR(hr.privateRate)} per eligible candidate and Government Projects at ${formatINR(hr.govRate)} per eligible candidate (Project Scope: Private & Government - Both)`
        : hr.scope === 'private'
        ? `Private Projects at ${formatINR(hr.privateRate)} per eligible candidate (Project Scope: Private Only; Government projects are excluded under this scope)`
        : `Government Projects at ${formatINR(hr.govRate)} per eligible candidate (Project Scope: Government Only; Private projects are excluded under this scope)`;

    return {
      documentHeadingLeft: 'HR / TALENT ACQUISITION',
      documentHeadingRight: 'AGREEMENT',
      documentSubtitle: `${hr.designation.toUpperCase()} — ${hr.scopeLabel.toUpperCase()} · PER-CANDIDATE PAYOUT`,
      openingParagraph: `This Hiring & Recruitment Association Agreement ("Agreement") is entered into on ${wordingValue('issueDate', issuedFormatted)} between A&H Solutions (Srinagar, Jammu & Kashmir, India) and ${wordingValue('employeeName', agreement.employeeName)} (Employee ID: ${wordingValue('employeeCode', agreement.employeeId)}), effective from ${wordingValue('joiningDate', joinedFormatted)}, appointing you as ${wordingValue('designation', hr.designation)} under the HR / Talent Acquisition division for project scope: ${wordingValue('recruitmentScope', hr.scopeLabel)}.`,
      hrPayoutBreakdown: hr,
      page1Clauses: [
        {
          title: '1. Core Recruitment & Talent Acquisition Scope of Work',
          body: `You are responsible for end-to-end hiring and recruitment support under A&H Solutions' approved project scope (${wordingValue('recruitmentScope', hr.scopeLabel)})-including sourcing genuine candidates, preliminary screening, verifying basic eligibility/KYC readiness, scheduling interviews with project/management leads, assisting with candidate onboarding, and maintaining accurate recruitment pipeline trackers without collecting any unauthorized fee from applicants.`,
        },
        {
          title: '2. Per-Candidate Payout Structure & Approved Project Scope',
          body: `This association operates strictly on a verified per-candidate payout structure (no fixed monthly retainer, sales multipliers, or profit-sharing slabs unless amended in writing): ${wordingValue('recruitmentTerms', scopeRatesClause)}. Only candidates hired directly under your approved project scope (${wordingValue('recruitmentScope', hr.scopeLabel)}) and formally logged in Company onboarding records qualify for payout.`,
        },
        {
          title: '3. Mandatory 45-Day Post-Selection Probation / Completion Rule',
          body: `Per-candidate recruitment payout becomes eligible ONLY after the hired candidate is (a) officially selected and onboarded by A&H Solutions, AND (b) successfully completes 45 consecutive days of active work/probation with the Company (Selection + 45 Days Active Completed). Zero payout is payable for non-selected applicants, no-shows, rejected profiles, absconding recruits, or dropouts/separations occurring before completion of 45 active working days.`,
        },
        {
          title: '4. Monthly Candidate Reporting, Audit & Verification Process',
          body: `All recruitment payouts are processed strictly on the basis of monthly candidate reports submitted by the Recruiter/HR Representative and reconciled/verified against official Company attendance, selection, and project-deployment records. No payout shall be released for unverified entries, duplicate candidate submissions, incomplete documentation, or dropouts prior to the 45-day completion milestone.`,
        },
      ],
      companyPolicyTitle: 'COMPANY POLICY',
      companyPolicyPoints: HR_COMPANY_POLICY_POINTS,
      payoutProcessTitle: '45-Day Eligibility, Monthly Report Reconciliation & Settlement',
      payoutProcessParagraphs: [
        `1. Monthly Reconciliation & 45-Day Verification: At the close of each calendar month, A&H Solutions reconciles your submitted Monthly Candidate Report against official selection registers and active attendance logs. Each candidate matures for payout strictly upon completing 45 active working days post-selection within your authorized scope (${wordingValue('recruitmentScope', hr.scopeLabel)}).`,
        `2. Exclusions & Disbursement: Unverified entries, duplicate/pre-existing profiles, non-selected candidates, and candidates leaving or terminated prior to completing 45 days are strictly ineligible for payout. Verified dues are settled in the approved monthly payout cycle subject to applicable statutory/TDS rules.${wordingValue('payoutNotes', additionalNotes)}`,
      ],
      acknowledgementParagraph: `Acceptance Declaration: I, ${wordingValue('employeeName', agreement.employeeName)}, hereby confirm that I have read, understood, and voluntarily accept this HR / Talent Acquisition Agreement (${wordingValue('designation', hr.designation)} · Scope: ${wordingValue('recruitmentScope', hr.scopeLabel)}), including the per-candidate payout rates (${wordingValue('recruitmentRates', hr.rateSummaryShort)}), the mandatory Selection + 45-Day active work completion rule, monthly candidate report verification, and the 6-Point Company Policy governed under the Supreme Court of India legal framework.`,
      compensationSummaryLabel: hr.rateSummaryFull,
      profitShareSummaryLabel: `${hr.scopeLabel} · Selection + 45 Days Completed`,
    };
  }

  // Standard Agreements: Project Manager (Manual Growth Multiplier X + 1x-Onward Payout)
  if (agreement.agreementRole === 'Project Manager') {
    const metrics = resolveAgreementMultiplierMetrics(agreement);
    const baselineStr = formatINR(metrics.baselineGrossProfit);
    const targetStr = formatINR(metrics.targetGrossProfit);
    const multLabel = metrics.multiplierLabel;
    const primaryPct = metrics.targetProfitSharePercent;
    const fallbackPct = metrics.fallbackProfitPercent;

    return {
      documentHeadingLeft: 'PROJECT MANAGER',
      documentHeadingRight: 'AGREEMENT',
      documentSubtitle: `${projectLabel.toUpperCase()} — ${multLabel} GROWTH & 1X-ONWARD PROFIT-SHARE AGREEMENT`,
      openingParagraph: `This Service & Engagement Agreement ("Agreement") is entered into on ${wordingValue('issueDate', issuedFormatted)} between A&H Solutions (Srinagar, Jammu & Kashmir, India) and ${wordingValue('employeeName', agreement.employeeName)} (Employee ID: ${wordingValue('employeeCode', agreement.employeeId)}), effective from ${wordingValue('joiningDate', joinedFormatted)}, for the role of Project Manager assigned to ${wordingValue('project', projectLabel)}.`,
      multiplierMetrics: metrics,
      page1Clauses: [
        {
          title: 'Clause 1 - Appointment, 1-Month Probation & Operational Responsibilities',
          body: `Engagement begins with a 1-month probation period; lack of measurable progress may lead to separation next month, while verified growth unlocks continuation and additional Company projects. Core duties: (1) end-to-end execution of ${wordingValue('project', projectLabel)}; (2) scaling monthly Gross Profit from 1x (${wordingValue('baseline', baselineStr)}) to ${wordingValue('multiplier', multLabel)} (${wordingValue('requiredTarget', targetStr)}); (3) team allocation & supervision; (4) daily attendance enforcement; (5) CRM/MIS accuracy; (6) daily & weekly reporting; (7) lead quality & KYC verification; (8) SLA & client coordination; (9) transparent expense accounting; and (10) zero fake/unauthorized bookings.`,
        },
        {
          title: 'Clause 2 - Compensation Structure',
          body: `The Project Manager shall not receive a fixed monthly salary under this arrangement. The Project Manager shall be entitled to up to ${wordingValue('profitSharePercent', String(primaryPct))}% of verified monthly Net Profit upon achieving the ${wordingValue('multiplier', multLabel)} Gross Profit target (${wordingValue('requiredTarget', targetStr)}) from the 1x baseline (${wordingValue('baseline', baselineStr)}). Payout eligibility and scaling apply strictly on performance achieved beyond the 1x baseline (${wordingValue('baseline', baselineStr)})-the payout percentage is calculated proportionally in accordance with actual growth achieved above 1x up to the ${wordingValue('multiplier', multLabel)} target (and if ${wordingValue('multiplier', multLabel)} is not fully achieved above 1x, the fallback/base share of ${wordingValue('fallbackSharePercent', String(fallbackPct))}% or proportional 1x+ slab as verified by management applies).`,
        },
        {
          title: 'Clause 3 - Performance Commitment',
          body: `Within the initial 30-day performance period, the Project Manager shall work toward scaling project results from the 1x Monthly Gross Profit Baseline (${wordingValue('baseline', baselineStr)}) to the ${wordingValue('multiplier', multLabel)} Monthly Gross Profit Target (${wordingValue('requiredTarget', targetStr)}). Both figures (1x = ${wordingValue('baseline', baselineStr)} and ${wordingValue('multiplier', multLabel)} = ${wordingValue('requiredTarget', targetStr)}) represent performance benchmarks and are not a guaranteed financial outcome.`,
        },
      ],
      companyPolicyTitle: 'COMPANY POLICY',
      companyPolicyPoints: COMPANY_POLICY_POINTS,
      payoutProcessTitle: 'Clause 6 - Profit Sharing and Payment',
      payoutProcessParagraphs: [
        `1. 1x-Onward Proportional Payout & Expense Reconciliation: Payout calculation applies strictly to verified performance achieved after crossing the 1x baseline (${wordingValue('baseline', baselineStr)}), scaled proportionally according to the actual growth milestone reached toward the ${wordingValue('multiplier', multLabel)} target (${wordingValue('requiredTarget', targetStr)}) up to ${wordingValue('profitSharePercent', String(primaryPct))}% Net Profit Share (or ${wordingValue('fallbackSharePercent', String(fallbackPct))}% fallback/1x+ slab where applicable). Verified monthly Net Profit is computed strictly after deducting all direct project expenses, team salaries/incentives, vendor outlays, and internal Company administrative costs, and is processed following monthly reconciliation and management approval.${wordingValue('payoutNotes', additionalNotes)}`,
        `2. Baseline Threshold & Zero/Negative Profit Rule: No profit-sharing payment shall be due for a month in which the project fails to cross the 1x baseline threshold (${wordingValue('baseline', baselineStr)}) or records zero or negative Net Profit. Approved disbursements are subject to applicable statutory/TDS deductions.`,
      ],
      acknowledgementParagraph: `By signing below, I, ${wordingValue('employeeName', agreement.employeeName)}, accept the Project Manager Agreement for ${wordingValue('project', projectLabel)}, including the zero-fixed-salary structure, 1x (${wordingValue('baseline', baselineStr)}) to ${wordingValue('multiplier', multLabel)} (${wordingValue('requiredTarget', targetStr)}) Gross Profit target, strictly 1x-onward up to ${wordingValue('profitSharePercent', String(primaryPct))}% (${wordingValue('fallbackSharePercent', String(fallbackPct))}% fallback) Net Profit Share, and the A&H Solutions Company Policy.`,
      compensationSummaryLabel: salaryText,
      profitShareSummaryLabel: `Up to ${primaryPct}% (${multLabel} = ${targetStr} from 1x = ${baselineStr}) / ${fallbackPct}% Fallback`,
    };
  }

  // Relationship Manager or Sales Manager (Manual Multiplier X + Auto-Calculated Target & Payout + Optional Fallback/Commission)
  const roleTitle = agreement.agreementRole || 'Relationship Manager';
  const isSales = roleTitle === 'Sales Manager';
  const metrics = resolveAgreementMultiplierMetrics(agreement);
  const baselineStr = formatINR(metrics.baselineGrossProfit);
  const targetStr = formatINR(metrics.targetGrossProfit);
  const multLabel = metrics.multiplierLabel;
  const targetPayoutStr = formatINR(metrics.targetPayoutAmount);
  const fallbackStr = formatINR(metrics.fallbackSalaryAmount);
  const midpointSalesStr = formatINR(metrics.midpointSalesAmount);
  const midpointPayoutStr = formatINR(metrics.midpointPayoutAmount);
  const calculatedStr = formatINR(metrics.calculatedPayoutAmount);

  const commissionClauseText =
    pct > 0
      ? ` alongside a ${pct}% Commission / Net Profit Share on verified realizations above deductions`
      : '';
  const agreedTarget = roleTitle === 'Relationship Manager' && Boolean(agreement.targetGrossProfit);
  const achievedClauseText = metrics.achievedPerformance !== undefined
    ? ` For recorded/evaluated achievement of ${formatINR(metrics.achievedPerformance)}, the auto-calculated payout equals ${calculatedStr}.`
    : '';

  return {
    documentHeadingLeft: roleTitle.toUpperCase(),
    documentHeadingRight: 'AGREEMENT',
    documentSubtitle: `${projectLabel.toUpperCase()} — ${multLabel} TARGET MULTIPLIER & PAYOUT AGREEMENT`,
    openingParagraph: `This Service & Employment Agreement ("Agreement") is entered into on ${wordingValue('issueDate', issuedFormatted)} between A&H Solutions (Srinagar, Jammu & Kashmir, India) and ${wordingValue('employeeName', agreement.employeeName)} (Employee ID: ${wordingValue('employeeCode', agreement.employeeId)}), effective from ${wordingValue('joiningDate', joinedFormatted)}, governing your appointment as ${wordingValue('position', roleTitle)} for ${wordingValue('project', projectLabel)}.`,
    multiplierMetrics: metrics,
    page1Clauses: [
      {
        title: `1. Target Multiplier (${wordingValue('multiplier', multLabel)}), Auto-Calculated Target & Compensation Structure`,
        body: `Based on the 1x Base Figure of ${wordingValue('baseline', baselineStr)} and manually assigned ${wordingValue('multiplier', multLabel)} Target Multiplier, your Required Monthly Target is ${agreedTarget ? 'set by agreement at' : 'automatically set at'} ${wordingValue('requiredTarget', targetStr)}${agreedTarget ? '' : ` (${wordingValue('baseline', baselineStr)} × ${wordingValue('multiplierNumber', String(metrics.multiplier))})`}. Achieving the ${wordingValue('multiplier', multLabel)} target (${wordingValue('requiredTarget', targetStr)}) unlocks a Target Achievement Payout / Salary of ${wordingValue('targetPayout', targetPayoutStr)}${wordingValue('commissionTerms', commissionClauseText)}. Payout scaling applies strictly beyond the 1x baseline (${wordingValue('baseline', baselineStr)}) toward ${wordingValue('requiredTarget', targetStr)} (e.g., reaching ${wordingValue('midpointPerformance', midpointSalesStr)} at 50% growth above 1x yields ${wordingValue('midpointPayout', midpointPayoutStr)}), while performance at or below 1x receives only the Fallback / Base Salary of ${wordingValue('fallbackSalary', fallbackStr)}.${wordingValue('recordedPayoutTerms', achievedClauseText)}${wordingValue('payoutNotes', additionalNotes)}`,
      },
      {
        title: isSales
          ? '2. Sales Operations, Performance Commitment & Reporting Duties'
          : '2. Client Relationship, Performance Commitment & Reporting Duties',
        body: isSales
          ? `As Sales Manager for ${wordingValue('project', projectLabel)}, you commit to scaling verified monthly sales from the 1x baseline (${wordingValue('baseline', baselineStr)}) toward the ${wordingValue('multiplier', multLabel)} target (${wordingValue('requiredTarget', targetStr)}) within the performance cycle (benchmark, not a guaranteed outcome). Duties include driving merchant/subscriber acquisition, coaching field executives, preventing fake/unverified orders, and submitting daily CRM & sales reports.`
          : `As Relationship Manager for ${wordingValue('project', projectLabel)}, you commit to scaling verified monthly output from the 1x baseline (${wordingValue('baseline', baselineStr)}) toward the ${wordingValue('multiplier', multLabel)} target (${wordingValue('requiredTarget', targetStr)}) within the performance cycle (benchmark, not a guaranteed outcome). Duties include managing merchant/subscriber relationships, coordinating onboarding/installations, resolving escalations, and maintaining daily CRM & attendance records.`,
      },
    ],
    companyPolicyTitle: 'COMPANY POLICY',
    companyPolicyPoints: COMPANY_POLICY_POINTS,
    payoutProcessTitle: 'Target Payout, 1x-Onward Proportional Scaling & Settlement Process',
    payoutProcessParagraphs: [
      `1. Automatic Target & Payout Calculation: Required Target equals 1x Baseline (${wordingValue('baseline', baselineStr)}) × ${wordingValue('multiplier', multLabel)} = ${wordingValue('requiredTarget', targetStr)}. Full ${wordingValue('multiplier', multLabel)} achievement unlocks ${wordingValue('targetPayout', targetPayoutStr)}${wordingValue('commissionTerms', commissionClauseText)}. Partial verified growth strictly beyond 1x (${wordingValue('baseline', baselineStr)}) scales proportionally between the Fallback Base (${wordingValue('fallbackSalary', fallbackStr)}) and Target Payout (${wordingValue('targetPayout', targetPayoutStr)})—calculated as Fallback + [(Achieved − ${wordingValue('baseline', baselineStr)}) / (${wordingValue('requiredTarget', targetStr)} − ${wordingValue('baseline', baselineStr)})] × (${wordingValue('targetPayout', targetPayoutStr)} − ${wordingValue('fallbackSalary', fallbackStr)}).${wordingValue('recordedPayoutNote', metrics.achievedPerformance !== undefined ? ` Calculated Payout at ${formatINR(metrics.achievedPerformance)}: ${calculatedStr}.` : '')}`,
      `2. Verification, Adjustments & Zero-Growth Threshold: All monthly payouts are processed after audit verification of genuine activations/sales, deduction of cancellations, chargebacks, direct project costs, and statutory/TDS compliance. Months failing to cross the 1x baseline (${wordingValue('baseline', baselineStr)}) or showing zero/negative realization receive no growth payout beyond ${wordingValue('fallbackSalary', fallbackStr)}.`,
    ],
    acknowledgementParagraph: `By signing below, I, ${wordingValue('employeeName', agreement.employeeName)}, confirm that I have read, understood, and voluntarily accept this ${wordingValue('position', roleTitle)} Agreement for ${wordingValue('project', projectLabel)}, including the 1x (${wordingValue('baseline', baselineStr)}) to ${wordingValue('multiplier', multLabel)} (${wordingValue('requiredTarget', targetStr)}) target multiplier structure, ${wordingValue('targetPayout', targetPayoutStr)} target payout (${wordingValue('fallbackSalary', fallbackStr)} fallback${wordingValue('commissionNote', pct > 0 ? ` + ${pct}% commission` : '')}), and the A&H Solutions Company Policy.`,
    compensationSummaryLabel: salaryText,
    profitShareSummaryLabel: `${targetPayoutStr} at ${multLabel} (${targetStr})${pct > 0 ? ` + ${pct}% Share` : ''} · Fallback ${fallbackStr}`,
  };
}



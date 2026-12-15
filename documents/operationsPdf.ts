import { createDocument, documentAmount, documentFont, verifyDocumentText, type DocumentFonts } from './typefaces';
import { agreementParticulars, jioFiberRetainerRole, jioFiberRetainerDesignation, jioFiberRetainerWorkMode, type ModuleRecord } from '../shared/modules';
import { COMPANY_POLICY_POINTS, HR_COMPANY_POLICY_POINTS, IT_COMPANY_POLICY_POINTS, getAgreementTemplate } from './agreementTerms';
import { agreementSection, sectionPairs, sectionText, type TemplateDoc, type TemplateOverrides, type TemplateSet } from './templates';
import { formatINR, formatLongDate } from './agreementFormat';
import { drawAgreement, type AgreementPages } from './agreementPdfLayout';
import { drawLetterhead } from './letterhead';
import { isSurveyLetterModule, type SurveyLetterModule } from '../shared/fieldSurvey';
import { renderFieldSurvey } from './fieldSurveyPdf';
import { details, footer, page as sheet, signatureBlockHeight, signatures, signatureSpacing } from './layout';

type Block = { heading?: string; lines: string[] };

export function documentContent(record: ModuleRecord, overrides?: TemplateOverrides): { title: string; blocks: Block[]; agreement?: AgreementPages } {
  const employee = record.employee;
  const blocks: Block[] = [];
  if (record.module === 'agreements') {
    const input = (record as ModuleRecord<'agreements'>).input;
    if (!input.particulars && !employee) throw new Error('Agreement is missing its employee particulars.');
    const person = input.particulars ?? agreementParticulars(employee);
    const retainership = input.position === jioFiberRetainerRole;
    const designation = input.customDesignation || (retainership ? jioFiberRetainerDesignation : person.designation);
    const project = record.projectTitle ?? employee?.project ?? '';
    const government = input.position === 'Operation Head (Government Projects)';
    const wordingValues: Record<string, string> = {};
    const terms = getAgreementTemplate({
      id: record.id, agreementCategory: government ? 'government' : 'standard',
      employeeId: person.code, employeeName: person.name, agreementRole: input.position,
      designation, department: person.department, projectName: project, technicalScope: person.technicalScope,
      phone: person.phone, email: person.email, address: person.address, emergencyContactName: person.emergencyContactName,
      emergencyContactNumber: person.emergencyContactNumber, bloodGroup: person.bloodGroup, dob: person.dateOfBirth,
      salaryAmount: input.monthlyBase / 100, profitSharePercent: government ? 35 : input.profitShare,
      fallbackProfitPercent: input.fallbackProfitPercent,
      basicSalary: input.basicSalary === undefined ? undefined : input.basicSalary / 100,
      hraAmount: input.hraAmount === undefined ? undefined : input.hraAmount / 100,
      specialAllowance: input.specialAllowance === undefined ? undefined : input.specialAllowance / 100,
      pfApplicable: input.pfTreatment === 'applicable', salaryNotes: input.payoutNotes,
      hrPrivateEligibleCount: input.privateEligibleCount, hrGovEligibleCount: input.governmentEligibleCount,
      fallbackSalaryAmount: input.fallback / 100, baselineGrossProfit: input.baseline / 100,
      targetGrossProfit: input.position === 'Relationship Manager' && input.targetGrossProfit ? input.targetGrossProfit / 100 : undefined,
      targetMultiplier: input.multiplier, achievedPerformance: input.achievedPerformance === undefined ? undefined : input.achievedPerformance / 100,
      hrProjectScope: input.recruitmentScope,
      hrPrivatePayoutRate: input.privateRate / 100, hrGovPayoutRate: input.governmentRate / 100,
      agreementReference: input.agreementReference, monthlyActivationTarget: input.monthlyActivationTarget,
      joiningDate: person.joiningDate, issueDate: input.date, generatedBy: record.createdBy, createdAt: record.createdAt,
    }, (tag, value) => { wordingValues[tag] = value; return value; });
    const values = { ...wordingValues, employeeName: person.name, employeeCode: person.code, position: input.position, project,
      joiningDate: formatLongDate(person.joiningDate), issueDate: formatLongDate(input.date) };
    if (retainership) return {
      title: terms.documentHeadingLeft + ' — ' + terms.documentHeadingRight,
      blocks,
      agreement: {
        retainership: { reference: input.agreementReference ?? '', issueDate: values.issueDate, notes: input.payoutNotes },
        name: person.name,
        subtitle: terms.documentSubtitle,
        salutation: `Dear ${person.name},`,
        opening: terms.openingParagraph,
        roleTerms: terms.page1Clauses.map(clause => ({ heading: clause.title, lines: [clause.body] })),
        policy: terms.companyPolicyPoints.map(rule => ({ heading: rule.heading, lines: [rule.text] })),
        particulars: [
          ['Full Name', person.name], ['Agreement Ref. No.', input.agreementReference ?? ''],
          ['Contact Number', person.phone], ['Email ID', person.email],
          ['Date of Joining', values.joiningDate], ['Date of Issue', values.issueDate],
          ['Project', project], ['Designation', designation],
        ],
        fullWidthParticulars: [['Residential Address', person.address]],
        summary: [
          ['MONTHLY COMPENSATION', formatINR(input.monthlyBase / 100) + ' / mo'],
          ['MONTHLY TARGET', (input.monthlyActivationTarget ?? 0).toLocaleString('en-IN') + ' Activations'],
          ['WORK MODE', jioFiberRetainerWorkMode], ['COUNT AUTHORITY', 'Official Backend Only'],
        ],
        settlement: [{ heading: terms.payoutProcessTitle, lines: terms.payoutProcessParagraphs }],
        acceptance: terms.acknowledgementParagraph,
      },
    };
    const policy = terms.companyPolicyPoints === HR_COMPANY_POLICY_POINTS ? 'agreement.policy.hr'
      : terms.companyPolicyPoints === IT_COMPANY_POLICY_POINTS ? 'agreement.policy.it' : 'agreement.policy.general';
    if (terms.companyPolicyPoints !== COMPANY_POLICY_POINTS && policy === 'agreement.policy.general') throw new Error('Unknown company policy list.');

    const opening = agreementSection(input.position, 'opening');
    const clauses = agreementSection(input.position, 'clauses');
    const settlement = agreementSection(input.position, 'settlement');
    const acceptance = agreementSection(input.position, 'acceptance');
    const editedClauses = (key: string) => sectionText(key, overrides, values).map(clause => {
      const [heading, ...lines] = clause.split('\n');
      return { heading, lines: lines.filter(line => line.trim()) };
    });

    const fixed = terms.fixedSalaryBreakdown;
    const recruitment = terms.hrPayoutBreakdown;
    const metrics = terms.multiplierMetrics;
    const summary: AgreementPages['summary'] = fixed ? [
      ['Fixed monthly salary', formatINR(fixed.totalMonthlySalary)],
      ['Provident fund', fixed.pfApplicable ? 'Applicable' : 'Not applicable'],
      ['Designation', fixed.designation], ['Department', fixed.department],
    ] : recruitment ? [
      ['Per-candidate rate', recruitment.rateSummaryShort], ['Eligibility', 'Selection + 45 active working days'],
      ['Designation', recruitment.designation], ['Recruitment scope', recruitment.scopeLabel],
    ] : metrics ? [
      ['1× baseline', formatINR(metrics.baselineGrossProfit)],
      ['Required target (' + metrics.multiplierLabel + ')', formatINR(metrics.targetGrossProfit)],
      metrics.mode === 'profit-share' ? ['Net profit share', `Up to ${metrics.targetProfitSharePercent}% · ${metrics.fallbackProfitPercent}% fallback`]
        : ['Target payout', formatINR(metrics.targetPayoutAmount)],
      metrics.mode === 'profit-share' ? ['Monthly salary', 'Profit share only'] : ['Fallback salary', formatINR(metrics.fallbackSalaryAmount)],
    ] : [
      ['Compensation', terms.compensationSummaryLabel], ['Profit share', terms.profitShareSummaryLabel],
    ];

    const particulars: AgreementPages['particulars'] = [
      ['Employee name', person.name], ['Employee ID', person.code],
      ['Joining date', values.joiningDate], ['Issue date', values.issueDate],
      ['Phone', person.phone], ['Email', person.email],
      ['Emergency contact', person.emergencyContactName], ['Emergency phone', person.emergencyContactNumber],
      ['Designation', fixed?.designation ?? recruitment?.designation ?? (designation || input.position)],
      ['Department', fixed?.department ?? person.department],
      ['Date of birth', person.dateOfBirth ? formatLongDate(person.dateOfBirth) : ''], ['Blood group', person.bloodGroup],
      ['Assigned project', project], ['Recruitment scope', recruitment?.scopeLabel ?? ''],
    ];
    const table: AgreementPages['table'] = fixed ? {
      title: 'Fixed salary breakdown',
      columns: ['Salary component', 'Monthly', 'Annual'],
      rows: ([['Basic salary', fixed.basicSalary], ['House rent allowance', fixed.hraAmount], ['Special allowance', fixed.specialAllowance],
        ['Total fixed salary', fixed.totalMonthlySalary]] as const).map(([name, amount]) => [name, formatINR(amount), formatINR(amount * 12)]),
      note: 'Provident fund: ' + (fixed.pfApplicable ? 'Applicable' : 'Not applicable'),
    } : recruitment ? {
      title: 'Per-candidate payout breakdown',
      columns: ['Project category', 'Rate / candidate', '45-day eligible', 'Payout'],
      rows: [
        ...(recruitment.includesPrivate ? [['Private', formatINR(recruitment.privateRate), recruitment.hasCandidateCounts ? String(recruitment.privateCount) : 'Monthly report',
          recruitment.hasCandidateCounts ? formatINR(recruitment.privateTotal) : 'As verified']] : []),
        ...(recruitment.includesGovernment ? [['Government', formatINR(recruitment.govRate), recruitment.hasCandidateCounts ? String(recruitment.govCount) : 'Monthly report',
          recruitment.hasCandidateCounts ? formatINR(recruitment.govTotal) : 'As verified']] : []),
        ['Total eligible payout', '', '', recruitment.hasCandidateCounts ? formatINR(recruitment.totalCalculatedPayout) : 'As verified'],
      ],
    } : undefined;

    return {
      title: input.customDesignation ? input.customDesignation + ' Agreement'
        : government ? 'Government Projects Executive Agreement' : input.position + ' Agreement',
      blocks,
      agreement: {
        subtitle: terms.documentSubtitle,
        salutation: `Dear ${person.name === person.name.toUpperCase() ? person.name.toLocaleLowerCase('en-IN').replace(/\b\p{L}/gu, letter => letter.toLocaleUpperCase('en-IN')) : person.name},`,
        name: person.name,
        summary,
        opening: overrides?.[opening] ? sectionText(opening, overrides, values).join('\n') : terms.openingParagraph,
        roleTerms: overrides?.[clauses] ? editedClauses(clauses) : terms.page1Clauses.map(clause => ({ heading: clause.title, lines: [clause.body] })),
        policy: sectionPairs(policy, overrides, values).map(rule => ({ heading: rule.heading, lines: [rule.text] })),
        particulars: particulars.filter(([, value]) => value),
        fullWidthParticulars: [
          ...(person.address ? [['Residential address', person.address] as [string, string]] : []),
          ...(person.technicalScope ? [['Technical scope', person.technicalScope] as [string, string]] : []),
        ],
        table,
        settlement: [
          ...(overrides?.[settlement] ? editedClauses(settlement) : [{ heading: terms.payoutProcessTitle, lines: terms.payoutProcessParagraphs }]),
          ...sectionPairs('agreement.extra', overrides, values).map(clause => ({ heading: clause.heading, lines: [clause.text] })),
        ],
        acceptance: overrides?.[acceptance] ? sectionText(acceptance, overrides, values).join('\n') : terms.acknowledgementParagraph,
      },
    };
  }
  if (record.module === 'payslips' && record.payroll) return { title: 'Monthly Payslip', blocks };
  if (record.module !== 'experience') throw new Error('Unsupported PDF template.');
  if (!employee) throw new Error('Document is missing its approved employee snapshot.');
  const input = (record as ModuleRecord<'experience'>).input;
  blocks.push({
    heading: 'TO WHOMSOEVER IT MAY CONCERN',
    lines: sectionText('experience.body', overrides, { employeeName: employee.name, employeeCode: employee.code, jobTitle: employee.title,
      department: employee.department, project: employee.project, joiningDate: formatLongDate(employee.joiningDate), endDate: formatLongDate(input.endDate),
      notes: input.notes || 'During their tenure with A&H Solutions, they demonstrated commendable professionalism, dedication, and integrity in discharging all assigned duties.' }),
  });
  return { title: 'Experience & Relieving Certificate', blocks };
}

export function renderOperationsPdf(record: ModuleRecord, logo: Uint8Array, draft: boolean, signature?: Uint8Array, fonts?: DocumentFonts, templates?: TemplateSet, stamp?: Uint8Array): ArrayBuffer {
  if (isSurveyLetterModule(record.module)) {
    return renderFieldSurvey(record as ModuleRecord<SurveyLetterModule>, logo, draft, signature, fonts, stamp);
  }
  const doc: TemplateDoc = record.module === 'agreements' ? 'agreement' : 'experience';
  const content = documentContent(record, templates?.overrides[doc]);
  const agreement = record.module === 'agreements' ? (record as ModuleRecord<'agreements'>).input : undefined;
  const pdf = createDocument(fonts);
  // Lets the server confirm a browser-built file belongs to exactly this record.
  pdf.setProperties({ keywords: `AH-STAMP:${record.id}:${record.template ?? ''}${record.module === 'payslips' ? '' : ` AH-WORDING:${doc}-${templates?.versions[doc] ?? 0}`}` });
  verifyDocumentText(pdf, [record.employee?.name, record.employee?.title, record.employee?.department, record.projectTitle,
    ...(Object.values(record.input).filter((value): value is string => typeof value === 'string')),
    ...Object.values(agreement?.particulars ?? {}),
    ...Object.values(agreement?.position === jioFiberRetainerRole ? {} : templates?.overrides[doc] ?? {}).flat()]);
  const left = 19, right = 191;
  const lineHeight = 5;
  let y = 0;
  pdf.setProperties({ title: content.title, author: 'A&H Solutions', subject: record.id });
  pdf.setCreationDate(new Date(record.createdAt));
  if (content.agreement) {
    drawAgreement(pdf, logo, content.title, content.agreement, record.id, draft, signature, stamp);
    return pdf.output('arraybuffer');
  }
  function page(first = false) {
    if (!first) pdf.addPage();
    drawLetterhead(pdf, logo, {
      department: record.module === 'payslips' ? 'HUMAN RESOURCES / PAYROLL' : 'HUMAN RESOURCES / EMPLOYMENT',
      reference: record.module === 'experience' ? 'Ref: AH/EXP/' + record.employee!.code : 'AH / ' + record.id.slice(0, 12).toUpperCase(),
      draft,
    });
    pdf.setFont(documentFont(pdf), 'bold').setFontSize(20).setTextColor('#102437').text(content.title, left, 42);
    y = 54;
  }
  function text(value: string, heading = false) {
    const applyFont = () => pdf.setFont(documentFont(pdf), heading ? 'bold' : 'normal')
      .setFontSize(heading ? 11 : 10).setTextColor(heading ? '#102437' : '#263646');
    applyFont();
    const lines = pdf.splitTextToSize(value, right - left) as string[];
    if (heading && y + (lines.length + 2) * lineHeight > 265) {
      page(); applyFont();
    }
    for (const line of lines) {
      if (y > 265) { page(); applyFont(); }
      pdf.text(line, left, y);
      y += lineHeight;
    }
    y += heading ? 2 : 3;
  }
  page(true);
  const employee = record.employee!;
  const signatureLimit = sheet.bottom - signatureSpacing - signatureBlockHeight(pdf);
  const input = record.input as { date?: string };
  const documentDate = formatLongDate(input.date ?? record.createdAt.slice(0, 10));
  if (record.module !== 'experience') y = details(pdf, y, [
    ['Employee', employee.name], ['Employee ID', employee.code],
    ['Position', employee.title], ['Department', employee.department],
    ...(record.module === 'payslips' ? [
      ['Project', employee.project], ['Compensation Model', employee.compensation.model === 'target' ? 'Target-Based' : 'On-Roll'],
    ] as [string, string][] : []),
  ]);

  if (record.module === 'payslips' && record.payroll) {
    const input = (record as ModuleRecord<'payslips'>).input;
    const pay = record.payroll;
    const monthLabel = new Intl.DateTimeFormat('en-IN', {
      month: 'long', year: 'numeric', timeZone: 'UTC',
    }).format(new Date(input.period + '-01T00:00:00Z'));
    const compensation = employee.compensation;
    const fixed = compensation.model === 'fixed';
    const money = (value: number) => documentAmount(pdf, value);
    const attendance: [string, string][] = [
      ['Working days', String(input.workDays)],
      ['Days present', String(input.presentHalfDays / 2)],
      ['Days absent', String(input.workDays - input.presentHalfDays / 2)],
      ['Attendance source', input.attendanceSource === 'approved' ? 'Approved register' : 'Manual entry'],
    ];
    if (!fixed) attendance.push(['Target achieved', (input.achieved / 100) + '%']);
    const earnings: [string, string][] = [['Base salary', money(compensation.base)]];
    if (fixed) earnings.push(['House rent allowance', money(compensation.housing)], ['Other allowances', money(compensation.allowances)]);
    else earnings.push(['Performance incentive', money(pay.incentive)]);
    earnings.push(['Total earnings', money(pay.gross + pay.incentive)]);
    const deductions: [string, string][] = [
      ['Attendance deduction', money(pay.attendanceLoss)],
      ['Target deduction', money(pay.targetLoss)],
      ['Other deductions', money(input.deductions)],
      ['Total deductions', money(pay.deductions)],
    ];

    const gap = 5;
    const width = (right - left - gap) / 2;
    const summaryHeight = 41 + (attendance.length + Math.max(earnings.length, deductions.length)) * 5.7;
    if (y + summaryHeight > signatureLimit) page();
    function section(title: string, rows: [string, string][], x: number, top: number, sectionWidth: number) {
      pdf.setFillColor('#edf2f6').roundedRect(x, top, sectionWidth, 7, 1, 1, 'F');
      pdf.setFont(documentFont(pdf), 'bold').setFontSize(9).setTextColor('#102437').text(title, x + 3, top + 4.8);
      rows.forEach(([label, value], index) => {
        const rowY = top + 11 + index * 5.7;
        pdf.setFont(documentFont(pdf), 'normal').setFontSize(9).setTextColor('#263646').text(label, x + 3, rowY);
        pdf.setFont(documentFont(pdf), 'bold').text(value, x + sectionWidth - 3, rowY, { align: 'right' });
        pdf.setDrawColor('#dce3e8').setLineWidth(.2).line(x + 2, rowY + 1.7, x + sectionWidth - 2, rowY + 1.7);
      });
    }
    text(monthLabel + '  |  ' + (fixed ? 'On-Roll' : 'Target-Based'), true);
    section('Attendance & Performance', attendance, left, y, right - left);
    y += 9 + attendance.length * 5.7;
    section('Salary Breakdown', earnings, left, y, width);
    section('Deductions', deductions, left + width + gap, y, width);
    y += 9 + Math.max(earnings.length, deductions.length) * 5.7;
    pdf.setFillColor('#102437').roundedRect(left, y, right - left, 12, 2, 2, 'F');
    pdf.setFont(documentFont(pdf), 'bold').setFontSize(10).setTextColor('#ffffff').text('NET PAY', left + 4, y + 7.7);
    pdf.setFontSize(13).setTextColor('#f4d782').text(money(pay.net), right - 4, y + 7.7, { align: 'right' });
    y += 16;
    if (input.notes) {
      const note = 'Deduction remarks: ' + input.notes;
      pdf.setFont(documentFont(pdf), 'normal').setFontSize(10);
      const lines = pdf.splitTextToSize(note, right - left) as string[];
      if (y + lines.length * lineHeight + 3 > signatureLimit) page();
      text(note);
    }
  } else {
    text('Date: ' + documentDate);
    for (const block of content.blocks) {
      pdf.setFont(documentFont(pdf), 'normal').setFontSize(10);
      const bodyLines = block.lines.reduce((total, line) =>
        total + (pdf.splitTextToSize(line, right - left) as string[]).length, 0);
      const keepHeight = bodyLines * lineHeight + (block.heading ? 10 : 4);
      if (y + keepHeight > signatureLimit) page();
      if (block.heading) text(block.heading, true);
      block.lines.forEach(line => text(line));
    }
  }

  if (y > signatureLimit) page();
  signatures(pdf, y + signatureSpacing, { image: draft ? undefined : signature, stamp: draft ? undefined : stamp });
  footer(pdf, { contactDetails: record.module === 'experience' });
  return pdf.output('arraybuffer');
}

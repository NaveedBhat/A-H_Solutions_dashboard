import { compensationSummary, formatMoney, type Employee } from '../shared/domain';

/** The compensation paragraph is generated from the salary figures, so it can never disagree with the annexure. */
export function compensationTerms(employee: Employee) {
  const pay = compensationSummary(employee.compensation);
  const isFixedSalary = employee.compensation.model === 'fixed';
  const annualFixedCTC = pay.annualFixed;
  const grossMonthlyEarnings = pay.monthlyFixed;
  const baseSalary = employee.compensation.base;
  const targetIncentive = pay.monthlyIncentive;
  const annualIncentive = targetIncentive * 12;
  const targetCount = employee.compensation.model === 'target' ? employee.compensation.monthlyTarget : 0;
  const eightyPercentCount = pay.probationTarget;
  const fmtNum = formatMoney;
  const probationThresholdText =
    targetCount > 0
      ? ` (80% threshold: ${eightyPercentCount} of ${targetCount} monthly activations)`
      : '';
  const fullTargetCountText =
    targetCount > 0 ? ` (${targetCount} activations)` : '';

  const compPara1 = isFixedSalary
    ? `The financial terms associated with your appointment under the On-Roll (Fixed Salary) model have been established as part of the offer extended to you. Your annual fixed CTC is INR ${fmtNum(annualFixedCTC)} per annum (INR ${fmtNum(grossMonthlyEarnings)} per month). This amount represents the annual compensation applicable to your position before deductions and other statutory adjustments.`
    : `The financial terms associated with your appointment under the Target-Based Compensation model have been established with an annual base salary of INR ${fmtNum(annualFixedCTC)} per annum (INR ${fmtNum(baseSalary)} per month), together with a performance-linked incentive of up to INR ${fmtNum(annualIncentive)} per annum (INR ${fmtNum(targetIncentive)} per month). During your 1-month probation period, the 80% target threshold rule applies${probationThresholdText}: achieving 80% target entitles full base salary without incentive; 100% target achievement${fullTargetCountText} gives full base salary plus full incentive; and below 80% results in proportional salary deduction. An incentive amount mentioned in this letter should not be interpreted as a guaranteed monthly payment.`;
  return compPara1;
}

/** The original wording. Each {{tag}} is replaced with the employee's details when the letter is built. */
export function offerDefaultSections(v: Record<string, string>) {
  return [
[
    `A&H Solutions is pleased to offer you the position of ${v.jobTitle} in ${v.department}, starting on ${v.joiningDate}. Your work location is ${v.location}. You will be assigned to ${v.project} and report to ${v.manager}.`,
    'Please confirm your acceptance by signing the acknowledgement at the end of this letter. If you have questions about the offer or your joining arrangements, contact the HR team before signing.',
    'Your reporting manager will guide you on your initial assignments, expected deliverables and reporting arrangements. We expect you to complete work with due care, meet agreed deadlines and raise issues early so they can be addressed.',
    'During your initial period, the Company may review your work quality, attendance, reliability and progress in the role. Continued employment is subject to satisfactory performance and compliance with company policies. Any formal confirmation will be communicated separately where applicable.',
    'The following sections set out your compensation, employment conditions and responsibilities. Please review them together with the salary annexure before accepting the offer.',
    'We look forward to welcoming you to A&H Solutions.',
  ],
[
    v.compensationTerms,
    "Your salary will be processed through the payroll mechanism maintained by A&H Solutions. Salary records, payroll calculations and applicable deductions will be maintained in accordance with the Company's payroll procedures and the statutory requirements applicable to your employment.",
    'Performance evaluation may take into account factors relevant to your assigned position, including achievement of defined objectives, quality of work, consistency, adherence to timelines and other measurable expectations communicated by the Company. Such evaluation may be used for applicable performance decisions and incentive determination.',
    "The responsibilities attached to your position may be reviewed periodically to ensure alignment with the Company's operational requirements. Where the nature of the business requires it, A&H Solutions may assign additional activities or responsibilities that are reasonably related to your role and professional capabilities.",
    'You are expected to ensure that the personal, banking and other information required for payroll administration is accurate and kept up to date. Any change that may affect payroll processing or statutory records should be communicated through the appropriate Company process.',
    "Compensation may be reviewed by A&H Solutions from time to time based on organizational considerations, role development, performance outcomes and applicable compensation practices. Any revision in compensation, where approved, will be communicated through the Company's authorized process and will take effect from the date specified in the relevant communication.",
    'The compensation figures stated in this letter are intended to describe the applicable annual employment structure. Actual amounts credited through payroll may differ from the stated annual figures due to statutory deductions, applicable contributions, attendance-related adjustments or other permissible payroll adjustments.',
    'You are responsible for reviewing the salary and employment information made available to you and for promptly bringing any material discrepancy to the attention of the appropriate Company representative. Corrections, where required, will be processed through the applicable payroll procedure.',
    'Employment records maintained by A&H Solutions may include information relating to your compensation, attendance, statutory benefits, performance and other employment particulars required for legitimate administrative and statutory purposes. You are expected to provide the Company with the information necessary to maintain these records accurately.',
  ],
[
    'Information obtained through your association with A&H Solutions may include business plans, operational information, client details, commercial information, internal processes, records and other information that is not intended for public disclosure. Such information is to be handled responsibly and used only for legitimate work purposes.',
    'You are expected to exercise appropriate care while accessing, storing, sharing or communicating information obtained during your employment. Information should not be copied, transferred or disclosed to persons who are not authorized to receive it, except where required for legitimate Company work or permitted through an approved process.',
    'Any documents, records, equipment, devices, credentials, materials or other resources provided to you for carrying out your responsibilities remain the business property of A&H Solutions. Such resources should be used responsibly and protected against loss, misuse, unauthorized access or damage.',
    'A&H Solutions expects every employee to maintain a professional and respectful working environment. You are expected to communicate responsibly, treat others with courtesy, avoid inappropriate conduct and ensure that your actions do not adversely affect colleagues, customers, clients or the reputation of the organization.',
    'Any situation that may create a conflict between your personal interests and your responsibilities towards A&H Solutions should be disclosed through the appropriate Company channel. Employees are expected to make decisions relating to their work objectively and in the legitimate interests of the organization.',
    'Your employment is also subject to the policies, procedures and operational guidelines communicated by A&H Solutions from time to time. You are expected to familiarise yourself with the requirements relevant to your work and comply with them during the course of your employment.',
    'You are expected to keep the Company informed of material changes to information relevant to your employment, including contact details and other records required for administrative or statutory purposes. Documents or declarations requested as part of employment administration should be provided within the applicable timelines.',
    'Company systems, communication channels and workplace resources should be used for appropriate purposes and in accordance with the instructions and guidelines applicable to them. Any suspected loss, unauthorized access or misuse of Company information or resources should be reported promptly through the appropriate channel.',
    "Work products, documents, reports, presentations, designs, processes, business materials, records or other deliverables created by you in connection with your responsibilities for A&H Solutions will be treated in accordance with the Company's applicable ownership and usage requirements. You are expected to maintain proper records of work created or handled as part of your employment and to use such materials only for authorized business purposes.",
    'Official communication relating to Company activities, clients, assignments, operational matters or internal decisions should be conducted through the communication channels and systems authorized by A&H Solutions. You should exercise appropriate discretion when communicating externally about matters connected with the Company.',
  ],
[
    'Either the employee or A&H Solutions may bring the employment relationship to an end in accordance with the applicable terms and procedures governing the employment. In case of resignation by the employee, a written notice of 30 days will ordinarily be required, unless otherwise agreed or permitted by the Company in writing. The Company may determine the applicable release date based on business requirements and completion of the required formalities.',
    'During the separation process, you will be expected to complete the responsibilities assigned to you, cooperate with the transition of ongoing work and provide the information or handover reasonably required for continuity of business operations.',
    'Before the completion of your employment, all Company property, documents, records, equipment, access credentials and other resources entrusted to you must be returned or dealt with in accordance with the instructions issued by A&H Solutions. You should not retain unauthorized copies of Company information after your employment ends.',
    'Access to Company systems, applications, communication channels and other resources may be modified or withdrawn as part of the separation process. You are expected to cooperate with such administrative measures and not attempt to access Company resources after your authority to do so has ended.',
    "Final salary, applicable dues, recoveries and other employment-related amounts will be processed in accordance with the Company's procedures and the terms governing your employment. Completion of required exit formalities may be necessary before the relevant records can be finalized.",
    'Any certificate, employment record or other documentation issued at the time of separation will be subject to the completion of applicable Company formalities and the accuracy of the employment records maintained by the organization.',
    'A&H Solutions reserves the right to take appropriate action where an employee is found to have engaged in serious misconduct, unauthorized disclosure of confidential information, misuse of Company resources, falsification of records or other conduct that materially breaches applicable Company requirements.',
    'Matters relating to employment that are not specifically addressed in this letter will be dealt with in accordance with the applicable Company policies, procedures and requirements in force from time to time.',
    'During the notice period, you are expected to continue performing your assigned responsibilities with due diligence and to support an orderly transition of ongoing work. This may include preparing status updates, sharing relevant work information, transferring responsibilities and assisting the designated person or team with the handover of assigned activities.',
    'Completion of the separation process will include the necessary clearance of Company property, information, access credentials, records and other responsibilities associated with your employment. A&H Solutions may complete the applicable exit formalities and records after the required clearances and handover obligations have been completed.',
  ]
  ];
}

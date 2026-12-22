/** The sections an administrator can hold back as "Coming soon". Administrators always see all of them. */
export const holdableSections = [
  ['employees', 'Employees', 'Employee directory, profiles and history'],
  ['projects', 'Projects', 'Client projects and assignments'],
  ['government', 'Government projects', 'Public programmes and milestones'],
  ['deployed-employees', 'Deployed employees', 'Deployment records, payroll and exports'],
  ['offers', 'Offer letters', 'Drafting, approving and issuing offer letters'],
  ['agreements', 'Agreements', 'Employment and executive agreements'],
  ['payslips', 'Payslips', 'Monthly pay calculation and payroll lock'],
  ['experience', 'Experience letters', 'Experience and relieving certificates'],
  ['letterhead', 'Official Letterhead', 'Event permission letters and A4 PDF export'],
  ['credentials', 'TL / ASM Credentials', 'Accounts for team leaders and area managers'],
  ['attendance', 'Daily attendance', 'Attendance records and corrections'],
  ['performance', 'Performance tracking', 'Targets and achievement by month'],
  ['reports', 'Jio Fiber Reports', 'Jio Fiber and AirFiber activations'],
  ['field-survey', 'Field Election Survey Letter', 'Field survey engagement letters'],
  ['political-survey-telecaller', 'Political Survey Telecaller', 'Telecaller engagement letters'],
  ['leave-requests', 'Leave requests', 'Staff review of employee leave'],
  ['profile-corrections', 'Profile corrections', 'Staff review of employee profile corrections'],
  ['templates', 'Document wording', 'Template changes and publishing history'],
  ['audit', 'Activity log', 'Administrative activity history'],
] as const;
export type HoldableSection = (typeof holdableSections)[number][0];
export const holdableKeys = holdableSections.map(([key]) => key) as HoldableSection[];

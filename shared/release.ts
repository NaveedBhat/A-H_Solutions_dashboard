import type { HoldableSection } from './features';

/**
 * RELEASE SWITCH (developer only).
 *
 * Sections listed here show a "Coming soon" page to everyone who signs in, administrators included,
 * and their data is refused by the server. Nothing else changes.
 *
 *   To hold a section:   add its name, for example  ['payslips', 'offers']
 *   To open it again:    delete its name from the list
 *   Then commit, push and deploy (see docs/RUNBOOK.md, "Changing what is released").
 *
 * Section keys are defined in shared/features.ts. The local demo Worker opens every section.
 */
export const comingSoon: HoldableSection[] = [
  'employees', 'projects', 'government', 'deployed-employees',
  'offers', 'agreements', 'payslips', 'experience', 'letterhead',
  'credentials', 'attendance', 'performance', 'reports',
  'field-survey', 'political-survey-telecaller',
  'leave-requests', 'profile-corrections', 'templates', 'audit',
];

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
 * Names you can use: employees, projects, government, offers, agreements, payslips, experience,
 * letterhead, credentials, attendance, performance, reports.
 * On your own computer (npm run dev and npm run worker:local) every section stays open so you can keep working.
 */
// export const comingSoon: HoldableSection[] = [];
// export const comingSoon: HoldableSection[] = ['employees', 'projects', 'government', 'offers', 'agreements', 'payslips', 'experience', 'letterhead', 'credentials', 'attendance', 'performance', 'reports'];
// export const comingSoon: HoldableSection[] = [ 'government', 'payslips', 'experience', 'credentials', 'attendance', 'performance', 'reports'];
export const comingSoon: HoldableSection[] = ['credentials', 'attendance', 'performance', 'reports'];

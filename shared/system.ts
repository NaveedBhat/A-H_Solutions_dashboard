import { deployedEmployeesCollection } from './deployedEmployees';
import { agreementTemplateCollection, documentModules } from './modules';

/** Every collection that holds records, in the order a full backup writes them. */
export const backupCollections = [
  agreementTemplateCollection,
  'portalStaff', 'portalEmployees', 'portalEmployment', 'portalAssignments', 'portalOffers', 'portalPayrollRuns', 'portalAudit',
  deployedEmployeesCollection, 'portal_projects', 'portal_government', 'portal_credentials', 'portal_attendance', 'portal_performance', 'portal_reports',
  'portalEmployeeAccess', 'portalEmployeeLeave', 'portalEmployeePresence', 'portalAttendanceClocks', 'portalProfileCorrections', 'portalMeta',
  'portal_agreements', 'portal_payslips', 'portal_experience', 'portal_field-survey', 'portal_political-survey-telecaller', 'portalTemplates', 'portalTemplateVersions', 'portalDiscarded',
] as const;
export const issuedCollections = ['portalOffers', ...documentModules.map(key => 'portal_' + key)];


export type BackupSnapshot = {
  app: 'ah-dashboard';
  format: 2;
  exportedAt: string;
  collections: Record<string, { id: string; sortAt: string; data: object }[]>;
};

export const backupManifestFile = 'manifest.json';
export type BackupSummary = { records: number; pdfsIncluded: number; issues: number };

export type BackupFrame = {
  name: string;
  size: number;
};

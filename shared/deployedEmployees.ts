import { z } from 'zod';
import { identifier, label } from './domain';

export const deployedEmployeesCollection = 'portal_deployed-employees';
export const deployedEmployeesPath = '/modules/deployed-employees';

export const deploymentCompensationModels = [
  'On Roll – A&H Solutions',
  'On Roll – Second Party',
] as const;

export const deployedEmployeeFields = z.strictObject({
  name: label,
  phone: z.string().trim().max(32).regex(/^\+?[0-9 ()-]+$/)
    .refine(phone => /^\d{7,15}$/.test(phone.replace(/\D/g, '')), 'Enter a valid phone number.'),
  joiningDate: z.iso.date(),
  department: label,
  location: label,
  compensationModel: z.enum(deploymentCompensationModels),
  salary: z.number().int().positive().max(100_000_000_000),
});

export const deployedEmployeeInput = deployedEmployeeFields.extend({ employeeId: identifier.nullable().optional() });

export type DeployedEmployeeFields = z.infer<typeof deployedEmployeeFields>;
export type DeployedEmployee = DeployedEmployeeFields & {
  id: string;
  employeeId?: string;
  revision: string;
  createdAt: string;
};

export const deployedEmployeeColumns = [
  'Name', 'Phone number', 'Date of joining', 'Department', 'Location', 'Compensation Model', 'Salary',
] as const;

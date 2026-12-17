import { deployedEmployeeColumns } from '../shared/deployedEmployees';

export const deployedReportHeaders = [
  ...deployedEmployeeColumns.slice(0, -1), 'Salary (INR)',
] as const;

export const deployedReportColors = {
  navy: '102437',
  slate: '43566A',
  gold: 'B18423',
  line: 'DCE4EB',
  alternate: 'F3F6F9',
  white: 'FFFFFF',
};

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
});

export function reportDate(iso: string) {
  return dateFormat.format(new Date(iso));
}

export function deployedReportCount(count: number) {
  return count.toLocaleString('en-IN') + (count === 1 ? ' employee' : ' employees');
}

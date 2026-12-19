import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { compensationSummary, engagementPayLabels, formatMoney, type Employee, type EmploymentChange, type ProjectAssignment } from '../shared/domain';
import type { ModuleRecord } from '../shared/modules';
import { api } from './client';
import { moduleStateLabels } from './moduleCatalog';

type History = { changes: EmploymentChange[]; assignments: ProjectAssignment[]; attendance: ModuleRecord<'attendance'>[] };
const day = (value: string) => new Date(value).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
function pay(employee: Employee) {
  const engagement = employee.manualEngagementPay;
  return engagement
    ? `₹${formatMoney(engagement.amount)} · ${engagementPayLabels[engagement.model]}`
    : `₹${formatMoney(compensationSummary(employee.compensation).monthlyTotal)} monthly · ${employee.compensation.model === 'fixed' ? 'Fixed' : 'Target-based'}`;
}
const employmentFields = [
  ['name', 'Name'], ['title', 'Role'], ['department', 'Department'], ['manager', 'Manager'],
  ['location', 'Location'], ['joiningDate', 'Joining date'], ['status', 'Status'],
] as const;

export function EmployeeHistory({ user, employee }: { user: User; employee: Employee }) {
  const [result, setResult] = useState<{ value?: History; error?: string }>({});
  useEffect(() => {
    let current = true;
    void api<History>(user, '/employees/' + employee.id).then(value => { if (current) setResult({ value }); })
      .catch(error => { if (current) setResult({ error: error.message }); });
    return () => { current = false; };
  }, [employee, user]);
  if (result.error) return <p className="error" role="alert">{result.error}</p>;
  const data = result.value;
  if (!data) return <p className="empty" role="status">Loading employee history…</p>;

  return <div className="profile-history">
    <details><summary>Employment and compensation history</summary>
      {data.changes.length ? <ul className="queue">{data.changes.map(item => {
        const before = item.before;
        const changes = employmentFields.filter(([key]) => before && before[key] !== item.after[key]);
        return <li key={item.id}><div><strong>{before ? 'Profile updated' : 'Profile created'}</strong>
          {changes.map(([key, label]) => <span key={key}>{label} from {before?.[key]} to {item.after[key]}</span>)}
          {(!before || JSON.stringify(before.compensation) !== JSON.stringify(item.after.compensation)
            || JSON.stringify(before.manualEngagementPay) !== JSON.stringify(item.after.manualEngagementPay)) &&
            <span>Compensation {before ? pay(before) + ' to ' : ''}{pay(item.after)}</span>}
        </div><small>{day(item.changedAt)}</small></li>;
      })}</ul> : <p className="empty">No profile changes have been recorded.</p>}
    </details>
    <details><summary>Project assignment history</summary>
      {data.assignments.length ? <ul className="queue">{data.assignments.map(item =>
        <li key={item.id}><strong>{item.projectTitle}</strong><small>{day(item.assignedAt)}</small></li>)}</ul>
        : <p className="empty">No project assignments have been recorded.</p>}
    </details>
    <details><summary>Attendance history</summary>
      {data.attendance.length ? <div className="table-wrap"><table><thead><tr><th scope="col">Date</th><th scope="col">Project</th><th scope="col">Attendance</th><th scope="col">Status</th></tr></thead>
        <tbody>{data.attendance.map(item => <tr key={item.id}><td>{day(item.input.date)}</td><td>{item.projectTitle}</td><td>{item.input.attendance}</td><td>{moduleStateLabels[item.state]}</td></tr>)}</tbody></table></div>
        : <p className="empty">No attendance has been recorded.</p>}
    </details>
  </div>;
}

# Employee Portal v2

## Product

Keep the dashboard for staff administration and give employees a dedicated mobile-first portal. Use the same employee, document, payroll, and attendance records so one action is reflected in both workspaces. Introduce v2 behind an employee-portal release flag and build against isolated local and staging data.

- **Today** shows shift status, confirmed check-in and check-out times, the next action, and open requests.
- **Attendance** shows a month calendar and accessible day list, with present, absent, half-day, leave, holiday, and missed punch states. Day details show shifts and corrections. Monthly totals distinguish provisional and approved time.
- **Leave** supports full and half days, balances and pending reservations, requests and cancellations, and approval history.
- **Pay** shows published monthly earnings, deductions, net pay, and downloadable issued payslips. A payment status requires a recorded payment source.
- **Documents** lists the employee’s current issued offer letters and agreements, with issue date and PDF download.

Use mobile navigation for Today, Attendance, Leave, Pay, and Documents. Desktop uses a compact workspace and a calendar with day details alongside it. Prioritize legible status labels, keyboard access, and visible saved or failed feedback for every action.

## Identity and ownership

Invite employees to activate an individual account and set their own credentials. Bind the authenticated Firebase UID to one verified employee record. Resolve that binding on the server for every self-service request. Give the employee area its own entry point and API scope. Test ownership on every document download and write, including cached or stale sessions. Keep PDFs in private storage and serve them after authorization. Record provisioning, access changes, and administrative decisions in the audit log.

## Admin workspace

Add **Employee profile → Attendance & Leave** with the daily timeline, monthly rollup, recorded punches, correction history, leave balance and decisions, and account status. Add a company-wide queue for open shifts, missing punches, pending corrections, and leave requests. Give payroll-authorized users the approved attendance inputs used for each pay run. Require a reason and retain before-and-after details for administrative overrides.

## Delivery sequence

1. **Accounts and portal shell.** Implement invitations, activation, recovery, disable and revocation, and a separate employee experience. Support employees with missing or duplicate contact addresses through an admin resolution flow.
2. **Attendance.** Reuse the existing attendance records and clock logic through employee-scoped endpoints. Derive times from the server and use the company timezone. Make duplicate requests safe and handle overnight shifts, interrupted connections, and missing check-outs. Corrections preserve the original punches and require a decision.
3. **Leave.** Add policy, holiday and work schedule configuration, balance ledger, approval and cancellation flows, and calendar integration. Approving a request applies the balance and calendar changes together. Confirm leave categories, accrual, carryover, workweek, holidays, approval roles, and cutoffs before enabling the workflow.
4. **Documents and pay.** Reuse archived issued PDFs and document lifecycle states. Link records to verified employee IDs. Route ambiguous links for review before publication. Carry only approved attendance into payroll, and respect locked runs and the existing Payslips release gate.
5. **Pilot and rollout.** Test with separate employee, admin, and payroll accounts and a small pilot group. Cover cross-account denial, stale sessions, concurrent punches, midnight rollover, overlapping leave, payroll reconciliation, archived PDF downloads, and mobile accessibility. Keep v1 available as a code baseline. For any additive schema rollout, retain compatibility with v1 and verify recovery separately from Git.

## Branches

- `v1` preserves the deployed dashboard baseline, including the Payroll Snapshot placement.
- `v2` starts from that baseline and holds the employee portal plan and implementation.
- Merge `v2` into `main` after pilot acceptance.

## Phase 1 local walkthrough

Open **Employees → employee profile → Employee portal access** as an administrator. Save the employee’s verified work email, then create the invitation link and share it privately. The link lets the employee set a password in `/employee`. After activation, they can sign in there with their work email and recover their password using the reset flow. Firebase manages password setup codes. The dashboard stores the employee account binding and its status.

**Disable access** blocks the employee workspace immediately on the server, including requests from existing sessions. If an email changes or a disabled employee needs a new account, Phase 1 does not offer self-service relinking or reactivation. Keep those cases out of the pilot until the account can be reconciled. The employee workspace currently shows the employee’s basic work profile.

The local demo enables the endpoints. For staging, opt in with `EMPLOYEE_PORTAL_ENABLED=true` and verify the Identity Platform service account can provision users and generate password setup links. Verify recovery email delivery and the password reset destination with the staging Firebase project before inviting real employees.

# A&H Solutions HR & Operations Portal

A standalone portal for A&H Solutions staff. React and Vite serve the dashboard, Firebase Authentication signs staff in, and a TypeScript Cloudflare Worker controls access to the Cloudflare D1 database and private R2 PDF storage. PDFs are built in the staff member's browser and checked and stored by the Worker (set `SERVER_PDF=true` on a paid Workers plan to build them on the server instead).

## Local development

Use Node 22 or later, Bun, the Firebase CLI, Java 21 or later, and Google Chrome for the browser tests.

```sh
bun install --frozen-lockfile
```

Put the emulator configuration in `.env.development.local`.

```dotenv
VITE_FIREBASE_API_KEY=local-emulator
VITE_FIREBASE_PROJECT_ID=demo-ah-portal
VITE_AUTH_EMULATOR=http://127.0.0.1:9191
```

Start the sign-in emulator with `firebase emulators:start --only auth --project demo-ah-portal` (no Java needed). Create the local database with `npm run db:migrate:local`, then seed demo data with `node scripts/seed-local.mjs`. Run `npm run build`, then start `npm run worker:local` and `npm run dev` in separate terminals. The UI uses [localhost port 3001](http://127.0.0.1:3001/), and its API uses port 8789. The development renderer uses Wrangler's local R2 storage.

The local seed script installs a synthetic signing image for browser tests. To preview issuance with an approved PNG, upload it to private Wrangler storage with `wrangler r2 object put ah-dashboard-local/private/signatures/ahmad-hassan-v1.png --file /absolute/path/to/signature.png --local --env local`. Set `DIRECTOR_SIGNATURE_KEY=private/signatures/ahmad-hassan-v1.png` in the ignored `.dev.vars.local` file and restart the Worker.

Demo identities are `admin@example.test`, `hr@example.test`, `payroll@example.test`, and `field@example.test`. The local-only password is `LocalPreview26!`. Provision production staff separately.

## Staff dashboard access

Staff sign-in and Staff access support Administrator and HR. Administrators manage all released modules, approve and issue documents, run payroll, and administer access. HR manages employee records, prepares and submits documents, works with attendance and performance records, and can read project and operations reports. HR navigation shows the pages available to that role. Existing Field and Payroll identities retain their scoped API access and are excluded from staff dashboard sign-in and Staff access.

## Workflows

- **Overview** shows role-filtered review queues and the latest issued documents.
- **Employees** stores the current profile, snapshots changes to employment and compensation, and shows project assignments, attendance, and issued documents. Assign employees from the project register.
- **Projects and Government Projects** track client, manager, territory, schedule, status, and assignment history. Government projects also track milestones.
- **Field Credentials** provisions Team Leader and Area Sales Manager accounts. The role record holds project and territory grants. Existing project-only accounts can be rebound to the current territory by saving their assignment again. Firebase password reset sets the user's password directly.
- **Daily Attendance, Performance Tracking, and Field Reports** save auditable records for review. Attendance supports corrections and project/date filters. Field CSV exports the filtered records visible to the user. A field account bound to a territory loses access when a project moves to another territory until HR operations reassigns the account through an administrator.
- **Offer Letters, Agreements, Payslips, and Experience Letters** support draft, PDF preview, submission, approval, issuance, and download. The company archive holds the exact issued copy with a SHA-256 checksum. Administrators can void a record or create a linked replacement draft. The prior PDF stays available and is marked superseded when the replacement is issued.
- **Payroll** calculates in integer paise and can use approved attendance. Approve every original payslip, then lock its pay period before issuing. A locked period accepts corrections as linked versions of issued payslips. The run total reflects the original lock; the issued document history records later corrections.

| Capability | Administrator | HR | Payroll | Field |
| --- | --- | --- | --- | --- |
| Employee profiles and history | Read and edit | Read and edit | — | — |
| Offer, agreement, and experience documents | Draft, approve, issue, revise | Draft, submit, view | — | — |
| Payroll | Draft, approve, lock, issue, revise | — | Draft, submit, view | — |
| Projects and milestones | Manage | View | — | Assigned scope |
| Field credentials | Manage | — | — | — |
| Attendance and performance | Record and review | Record, request attendance correction | — | — |
| Field reports | Submit, review, export | View and export | — | Submit, view, export within assignment |

## Architecture and verification

- `src/` contains authenticated screens, registers, and PDF previews.
- `shared/` contains validated contracts, pay calculations, and workflow states.
- `worker/` verifies identity and permissions, writes D1 records with optimistic concurrency (a `rev` check) and all-or-nothing batches, and handles the private R2 archive.
- `documents/` contains versioned A4 jsPDF templates. Version 2 embeds the A&H Document Sans subset of Noto Sans for selectable Latin, Greek, Cyrillic, and rupee text. Templates retain the established wording and A&H letterhead.
- `tests/` covers calculations, role restrictions, document history, upload retry, and local browser workflows.

Run `npm test`, `npm run build`, and `npm run test:e2e` after starting the emulators and local servers. To render samples:

```sh
node --import tsx scripts/render-samples.ts /tmp/ah-portal-pdf-check
node --import tsx scripts/render-operations-samples.ts /tmp/ah-portal-pdf-check
```

## Production release

1. Confirm the dedicated Firebase project and Cloudflare account for `dashboard.ahsolutions.in`. Create the D1 database (`wrangler d1 create ah-dashboard`), put its id in `wrangler.jsonc`, and apply the schema with `npm run db:migrate`. The browser never talks to the database: every read and write goes through the Worker.
2. Enable Firebase email/password authentication and authorize the dashboard domain. Create each approved staff account and its role record with `node scripts/seed-staff.mjs email "Full Name" admin|hr|payroll` (it also emails them a link to choose their own password). For field users, provision through the portal so the assignment and identity match.
3. Set `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, and `VITE_FIREBASE_PROJECT_ID` in the production build environment. Set `FIREBASE_PROJECT_ID` and `FIREBASE_SERVICE_ACCOUNT` in the Worker. Keep the service account in Worker secrets with access limited to the dedicated Firebase project and required identity operations. Exclude all emulator settings from production.
4. Enable R2 in the intended Cloudflare account. Create private bucket `ah-dashboard-documents` and keep public access disabled. Store the approved signature in the bucket at a versioned key such as `private/signatures/ahmad-hassan-v1.png`. Set `DIRECTOR_SIGNATURE_KEY` to that key. Drafts show the company signature block with a blank signature line. Issuance requires the configured signature image. Previously issued PDFs retain their original bytes. Before deploying stamp support, upload the approved transparent company PNG to `ah-dashboard-documents/private/stamps/company-v1.png` using Wrangler with `--remote`. For local preview, use `ah-dashboard-local/private/stamps/company-v1.png` with `--local --env local`. Use `--file /absolute/path/to/stamp.png` and keep each bucket private. The local seed supplies a synthetic stamp when no stamp has been installed.
5. Configure paired backups and rehearse the recovery procedure below. Use company-approved templates and payroll cases for acceptance. Set `OFFER_ISSUANCE_ENABLED=true` and `DOCUMENT_TEMPLATES_APPROVED=true` in the Worker only after the relevant sign-off.
6. Run `npm run deploy` and attach the approved custom domain in Cloudflare. On the live domain, verify Firebase sign-in, project and role restrictions, issuance of approved synthetic PDFs, retrieval in a fresh session, and CPU usage during PDF generation before onboarding staff.

### Backup and recovery

- **Database:** D1 keeps point-in-time restore (Time Travel: about 7 days on the free plan, 30 on paid; check Cloudflare's current limits). Restore with `wrangler d1 time-travel restore ah-dashboard --timestamp <ISO time>`. For a copy you keep, use **System → Download full backup** in the dashboard (an administrator tool; it includes personal and payroll data, so store it securely) or `npm run db:export -- backup.sql`.
- **PDFs and the signature** live in the private R2 bucket `ah-dashboard-documents`; keep a periodic copy of the bucket (`ah-dashboard-backups` is reserved for that) and a separate protected copy of the signature image.
- **Integrity:** **System → Check issued PDFs** re-checks every stored PDF against the checksum recorded when it was issued. Run it after any restore and monthly.
- **Health:** `GET /api/health` reports whether the Worker can reach its database and storage (no data is returned). Point an uptime monitor at it.
- **Rehearse a restore** into a scratch D1 database and R2 bucket before relying on it. Verify staff accounts, then open access.

For a document stuck in **Issuance pending**, correct the storage or signature error and retry the same record. The archive write is create-only. If the original bytes are already present, retry uses that copy. If an **Issued** record's object is missing or fails its checksum check, restore the exact object from backup and verify it. Preserve all existing issued files and their history during restore.

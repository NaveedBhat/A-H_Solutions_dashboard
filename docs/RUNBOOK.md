# A&H dashboard: runbook

## What is stored where
| What | Where | Protection |
|---|---|---|
| All records (people, offers, payslips, projects, attendance) | Cloudflare D1 `ah-dashboard` | Point-in-time restore (Time Travel: 7 days free, 30 days paid) plus the downloadable backup below |
| Activity log (who did what, and when) | Cloudflare D1 `ah-dashboard`, its own small table `audit_log` | About 120 bytes per entry, deleted after 30 days. Included in the downloadable backup. Entries cannot be edited in the app |
| Issued PDFs | R2 bucket `ah-dashboard-documents` | A second copy of every PDF in `ah-dashboard-backups`; each file has a SHA-256 checksum recorded when it was issued |
| Company signature image | R2, `private/signatures/…` | Keep your own copy of the original PNG |
| Sign-in accounts and passwords | Firebase Authentication (project `ahsolutions-dashboard`) | Google manages password storage. Staff roles live in D1, not in Firebase |

Nothing is public: the browser can only call the Worker, which checks the signed-in person's role on every request.

## Routine
- **Monthly (put it in a calendar):** Overview → System → **Download full backup**. Store the file somewhere private and separate from Cloudflare (it contains personal and payroll data). The ZIP contains a consistent database snapshot of up to roughly 12 MiB as `backup.json`, an Excel workbook from that snapshot, verified original PDFs, and `manifest.json`. Open the manifest to check for missing or damaged PDFs. For larger databases, use the D1 SQL export (see README).
- **After every month-end payroll lock:** download a backup.
- **Uptime:** point a free monitor at `/api/health` (it returns 200 when the database and storage are reachable, 503 otherwise).
- **Staff leaving:** Administration → Staff access → Edit access → Revoked. Access ends on their next request. (Field accounts can also be deactivated in Field credentials.)

## If something goes wrong
- **Someone changed or deleted records by mistake (within 7 days):** `wrangler d1 time-travel info ah-dashboard` shows the current bookmark; `wrangler d1 time-travel restore ah-dashboard --timestamp <ISO time before the mistake>` rolls the whole database back (it also undoes legitimate changes made since, so export first with `npm run db:export -- before-restore.sql`).
- **The database is lost or damaged:** create it again (`wrangler d1 create ah-dashboard`, put the new id in `wrangler.jsonc`), run `npm run db:migrate`, then `npm run db:restore -- <backup file> --remote`. Restoring twice is harmless; records with the same id are replaced.
- **A PDF is missing or corrupt:** System → Check issued PDFs → Repair from backup copies. If both copies are gone, find the PDF in the downloaded ZIP and use the original object key and checksum metadata recorded in `manifest.json`.
- **People see "The service was busy":** they were hit by a short Cloudflare hiccup or the free plan's per-request time limit. Reading pages retry on their own; for a failed save, check whether it saved (open the record) before trying again.
- **Daily limits reached (free plan):** Workers allow 100,000 requests a day and D1 100,000 rows written / 5 million rows read a day; after that requests fail until midnight UTC. Large imports should be spread across days. The $5/month Workers plan lifts all of this.
- **You cannot sign in:** use "Set or reset your password". If no administrator can sign in, run `node scripts/seed-staff.mjs email "Name" admin` with the service-account key to restore access.

## Account security (do these once)
1. Turn on two-step verification for the Google account that owns Firebase and for the Cloudflare account. Either account being taken over would expose everything.
2. Keep **at least two administrators** so one lost account never locks the company out.
3. The Firebase service-account key is a master credential. Store it in a password manager and delete stray copies (for example from Downloads or Documents). It is already stored as a Worker secret.
4. Share backup files only with people who may see payroll data.

## Limits to know about (free plans)
- Workers: 100,000 requests/day, 10 ms processing per request (typical use here is 1 to 5 ms; cold starts occasionally take more).
- D1: 500 MB per database, 5 GB per account, 5 million rows read and 100,000 rows written per day. Each saved record writes a few rows because of its indexes.
- R2: 10 GB storage and 1 million writes a month free (about 30,000 PDFs at 340 KB each), then $0.015 per GB-month.


## Changing the wording of documents

Administrators open **Document wording** in the sidebar. Choose the document (offer letter, agreements, experience certificate), edit, then:
1. **Preview PDF** shows the result with sample details. Nothing is saved or issued.
2. **Save draft** keeps unfinished work. It is not live.
3. **Publish** makes it the wording for new and re-opened documents. Every publish is kept as a numbered version; **Load as draft** brings any older version (or the original wording) back, and publishing that rolls back.

Documents already issued are never changed. Each new issued PDF records the wording version inside its file (`AH-WORDING:offer-3`). Salary, payout and payroll text is generated from the record and cannot be edited here. Template records are included in the full backup.

## Everyday tools

- **Search** in the Employees, Offer letters and every document register searches the whole register by name, code or title, not only the rows on screen.
- **Export CSV** (Employees, and every register) downloads every record, not just the visible page. **Import CSV** on Employees adds many employees at once: download the template, fill it in, import. Existing employees are never overwritten and problem rows are listed and skipped.
- **Activity log** (administrators) shows who did what and when.
- The **System** panel reminds you when the last full backup is more than 30 days old.

## Changing what is released ("Coming soon")

Open `shared/release.ts`. The list `comingSoon` holds back sections for everyone who signs in, administrators included, and the server refuses their data too. The sign-in session reads the active list from the Worker. The local demo Worker opens every section.

- Hold a section: put its name in the list, for example `['payslips', 'offers']`.
- Open it again: delete its name.
- Run `npm run deploy` from the dashboard project, then check `/api/health` on the live domain. Its `heldSections` should match the list you deployed. See `shared/features.ts` for the release-switch keys.

## Deploying a change

Run these in the project folder (Node 22):

    npm run build        # checks the code and builds the screens
    npm run deploy       # release check, build and publish to Cloudflare

`npm run deploy` is what puts a change on the live site; pushing to GitHub alone does not. If the database layout changed, run `npm run db:migrate` first. To publish automatically on every push to `main`, connect the repository in Cloudflare (Workers and Pages, the Worker, Settings, Builds) with build command `npm run build`, deploy command `npx wrangler deploy --env ''`, and the three `VITE_FIREBASE_*` values as build variables.

## Removing a document made by mistake

Administrators can **Discard** a document that was never issued: open it while it is a draft or in review, choose Discard and give a reason. It leaves the register for good; a copy (with who discarded it and why) is kept in `portalDiscarded`, which is part of every full backup, and the Activity log records it. Approved, issuing and issued documents cannot be discarded: an issued document is voided or reissued instead. Discarding a replacement draft frees the original to be reissued again. To bring one back, restore a full backup taken before it was discarded (restoring replaces records with the same id and deletes nothing), or ask a developer to re-create it from the copy in `portalDiscarded`.


## Giving, changing and removing access (Staff access)

Administrators open **Administration → Staff access**.
- **Add staff:** enter the full name, work email and role (Administrator, HR, Payroll or Field). A field account can also get one active project. The new person then uses **Set or reset your password** on the sign-in page to choose a password.
- **Change a role or revoke/restore access:** Edit access, then Save. It takes effect on the person's next request, and every change is in the Activity log.
- **Safeguards:** you cannot change your own access (ask another administrator), and an administrator who has just lost access cannot save a change. If the person already has a Firebase sign-in, it is reused only when its email is verified.
- `node scripts/seed-staff.mjs email "Name" admin|hr|payroll` still works as a fallback if no administrator can sign in.


## Activity log: what is kept, and how it stays small

- **What is logged:** changes and decisions: adding, editing, approving, issuing, voiding, deleting, payroll locks, access changes. Routine work (check-ins, check-outs, field reports, manual attendance entries) is **not** logged, because it already shows who made it and when on its own record.
- **What an entry says:** who, what, which record, when, and a short note. An employee edit names the fields that changed (and old and new values for non-sensitive ones; pay and contact details are named, never copied). A deletion records the name of what was deleted.
- **How long:** **30 days.** Older entries are deleted for good, from the Activity log screen and from the database. A scheduled job removes them daily at 21:30 UTC. The Activity log itself shows only entries within the retention window.
- **Keeping older history:** the full backup (System → Download full backup) includes the current log. Download it before an entry's 30 days are up if you need it later; once deleted, an entry cannot be brought back (a restore of an older backup would bring it back, and the next daily clean-up would remove it again).
- **Deploying this change:** run `npm run db:migrate` **before** `npm run deploy`, and deploy straight after. The migration moves the existing entries into the new table. If any entry was written by the old version between the two steps, run the migration file once more (`npx wrangler d1 execute ah-dashboard --remote --file migrations/0002_audit_log.sql`); it only moves what is still in the old place. `npm run deploy` also registers the daily schedule.
- **Restoring a backup:** Extract `backup.json` from the ZIP before using `restore-backup.ts`. The script puts the Activity log back into `audit_log`. Pass `--local --persist-to <scratch-dir>` when rehearsing locally. A remote restore requires `--remote` explicitly. Restore merges records by ID. Employee access records, leave, attendance, profile corrections and settings are included in the D1 backup. The downloaded ZIP includes the PDF bytes separately from the JSON. Firebase Auth accounts have a separate backup.

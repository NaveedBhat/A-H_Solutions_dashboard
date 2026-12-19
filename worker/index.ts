import { adminProfileCorrections } from './profileCorrections';
import { adminLeave } from './employeeLeave';
import { closeDueEmployeeShifts, employeeAccess, employeePortal, employeeSettingsApi } from './employeePortal';
import { businessDate, employeeSchema, identifier, offerActionSchema, offerDraftSchema, offerReviewStates, type Employee, type Offer } from '../shared/domain';
import { employeePortalEnabled, serverPdf, type Env } from './environment';
import { database, WriteConflict } from './database';
import { officialPdf, readUpload } from './archive';
import { loadCompanyStamp, loadIssuanceSignature } from './documentBrand';
import { applyOfferAction, audit, offerBytes, offersCollection } from './offers';
import { authenticate } from './staff';
import { staffAccess } from './staffAccess';
import { isStaffPortalRole, isTlRegister, staffPortalRoleError } from '../shared/staffAccess';
import { canReadModule, documentModules, isFieldLeader, jioFiberRetainerRole, reportActivities, showGooglePayRevisitReports, type ModuleKey, type ModuleRecord } from '../shared/modules';

import { body, HttpError, json, noCache } from './http';
import { moduleApi, visibleProjects } from './modules';
import { deployedEmployeesApi } from './deployedEmployees';
import { deployedEmployeesPath } from '../shared/deployedEmployees';
import { reviseDocument } from './documentVersions';
import { FieldSurveyOverflow } from '../documents/fieldSurveyPdf';
import { UnsupportedDocumentText } from '../documents/typefaces';
import { payrollRun } from './payrollRuns';
import { deleteApi, retryPendingPdfDeletions } from './deletion';
import { auditCutoff } from './auditPolicy';
import { employeeCodeInUse, employeeCollection, employeeProfile, employeeRecordId, employmentEntry, guardEmployeeCode, nextEmployeeCode } from './employees';
import { matchIssuedEmployee } from './issuedEmployee';
import { health, system } from './system';
import { templates } from './templates';
import { blockIfSoon, heldSections } from './features';

function createOfferDraft(employee: Employee, letterDate: string, createdBy: string): Offer {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(), employee, letterDate, state: 'draft',
    template: 'offer-v2', createdBy, createdAt: now, updatedAt: now,
  };
}

async function api(request: Request, env: Env) {
  const url = new URL(request.url);
  if (url.pathname === '/api/employee-portal/documents' || url.pathname.startsWith('/api/employee-portal/documents/')) return employeePortal(request, env, url);
  if (url.pathname === '/api/employee-portal/session' || url.pathname === '/api/employee-portal/attendance' || url.pathname === '/api/employee-portal/presence' || url.pathname === '/api/employee-portal/leave' || url.pathname === '/api/employee-portal/profile-corrections') return employeePortal(request, env, url);
  const staff = await authenticate(request, env);
  if (!staff) throw new HttpError(401, 'An active staff account is required.');
  if (staff.role === 'tl') {
    const [, , route, register] = url.pathname.split('/');
    const canRead = request.method === 'GET' && (
      url.pathname === '/api/session' || url.pathname === '/api/leave-requests' ||
      (route === 'modules' && isTlRegister(register ?? ''))
    );
    const canLogExport = request.method === 'POST' && url.pathname === '/api/export-log';
    if (!canRead && !canLogExport) throw new HttpError(403, 'This action is restricted for TL accounts.');
  }
  blockIfSoon(env, url.pathname, request.method);
  const systemRoute = url.pathname.match(/^\/api\/system\/(usage|status|backup|backup-done|audit|verify|repair)$/);
  if (systemRoute) return system(request, env, staff, systemRoute[1] ?? '');
  const templateRoute = url.pathname.match(/^\/api\/templates(?:\/(.*))?$/);
  if (templateRoute) return templates(request, env, staff, (templateRoute[1] ?? '').split('/').filter(Boolean));
  if (url.pathname === '/api/session' && request.method === 'GET') {
    if (!isStaffPortalRole(staff.role)) throw new HttpError(403, staffPortalRoleError);
    return json({ ...staff, heldSections: heldSections(env), pdfMode: serverPdf(env) ? 'server' : 'browser', employeePortalEnabled: employeePortalEnabled(env) });
  }
  if (url.pathname === '/api/office-hours') return employeeSettingsApi(request, env, staff, 'office-hours');
  if (url.pathname === '/api/break-policy') return employeeSettingsApi(request, env, staff, 'break-policy');
  if (['/api/leave-requests', '/api/leave-policy'].includes(url.pathname) && ['GET', 'POST'].includes(request.method)) {
    return adminLeave(request, env, staff, url.pathname.endsWith('/leave-policy'));
  }
  if (employeePortalEnabled(env) && url.pathname === '/api/profile-corrections') return adminProfileCorrections(request, env, staff);
  const employeeAccessRoute = url.pathname.match(/^\/api\/employee-access\/([^/]+)$/);
  if (employeeAccessRoute) return employeeAccess(request, env, staff, employeeAccessRoute[1]);
  const staffRoute = url.pathname.match(/^\/api\/staff-access(?:\/([^/]+))?$/);
  if (staffRoute) return staffAccess(request, env, staff, staffRoute[1]);
  if (['/api/brand/signature', '/api/brand/stamp'].includes(url.pathname) && request.method === 'GET') {
    if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can issue official documents.');
    const png = url.pathname === '/api/brand/stamp' ? await loadCompanyStamp(env, false, url.searchParams.get('module') === 'political-survey-telecaller') : await loadIssuanceSignature(env, false);
    if (!png) throw new HttpError(503, 'The company signing asset is unavailable.');
    return new Response(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer, { headers: { ...noCache, 'Content-Type': 'image/png' } });
  }

  if (url.pathname === '/api/oversight' && request.method === 'GET') {
    const queues: { key?: string; module: ModuleKey; title: string; states: string[]; position?: string; excludePosition?: string; activity?: typeof reportActivities[number] }[] = [
      { module: 'attendance', title: 'Attendance corrections', states: ['correction'] },
      { module: 'payslips', title: 'Payslips awaiting action', states: ['review', 'approved', 'issuing'] },
      { module: 'reports', title: 'Jio Fiber Reports awaiting review', states: ['submitted'],
        activity: showGooglePayRevisitReports ? undefined : reportActivities[0] },
      { module: 'performance', title: 'Performance reviews pending', states: ['submitted'] },
      { module: 'agreements', title: 'Agreements awaiting action', states: ['review', 'approved', 'issuing'], excludePosition: jioFiberRetainerRole },
      { key: 'jiofiber-offer', module: 'agreements', title: 'JioFiber offer letters awaiting action', states: ['review', 'approved', 'issuing'], position: jioFiberRetainerRole },
      { module: 'experience', title: 'Experience letters awaiting action', states: ['review', 'approved', 'issuing'] },
      { module: 'field-survey', title: 'Field survey letters awaiting action', states: ['review', 'approved', 'issuing'] },
      { module: 'political-survey-telecaller', title: 'Telecaller letters awaiting action', states: ['review', 'approved', 'issuing'] },
    ];
    const db = database(env);
    const held = heldSections(env);
    const visible = staff.role === 'field' ? [] : queues.filter(queue => canReadModule(queue.module, staff.role) && !held.includes(queue.module));
    const [offerCount, ...counts] = await Promise.all([
      (staff.role === 'admin' || staff.role === 'hr') && !held.includes('offers')
        ? db.countByState(offersCollection, offerReviewStates) : null,
      ...visible.map(queue => db.countByState('portal_' + queue.module, queue.states, queue.position, queue.excludePosition, queue.activity)),
    ]);
    return json([
      ...(offerCount === null ? [] : [{ module: 'offers', title: 'Offer letters', states: offerReviewStates, count: offerCount }]),
      ...visible.map((queue, index) => ({ ...queue, count: counts[index] })),
    ]);
  }

  if (url.pathname === '/api/today-operations' && request.method === 'GET') {
    const held = heldSections(env);
    const attendance = !held.includes('attendance') && canReadModule('attendance', staff.role, staff.uid);
    const reports = !held.includes('reports') && canReadModule('reports', staff.role, staff.uid);
    const db = database(env);
    const date = businessDate();
    const scope = staff.role === 'field' ? await visibleProjects(db, staff, held) : null;
    const data = await db.todayOperations(date, scope, isFieldLeader(staff) ? undefined : staff.territories, attendance, reports);
    return json({ ...data, date, attendance, reports });
  }

  if (url.pathname === '/api/overview' && request.method === 'GET') {
    // A few cheap counts for the overview tiles. Field staff see none: their screen is built from their own registers.
    if (staff.role === 'field') return json({});
    const db = database(env);
    const since = businessDate().slice(0, 8) + '01';
    const held = heldSections(env);
    const documents = [
      ...(['admin', 'hr'].includes(staff.role) && !held.includes('offers') ? [offersCollection] : []),
      ...documentModules.filter(key => canReadModule(key, staff.role) && !held.includes(key)).map(key => 'portal_' + key),
    ];
    const people = ['admin', 'hr'].includes(staff.role);
    const [employees, projects, government, issuedThisMonth] = await Promise.all([
      people && !held.includes('employees') ? db.total(employeeCollection) : null,
      people && !held.includes('projects') ? db.total('portal_projects') : null,
      people && !held.includes('government') ? db.total('portal_government') : null, db.issuedSince(documents, since),
    ]);
    return json({ employees, projects: projects === null ? null : projects + (government ?? 0), issuedThisMonth });
  }

  if (url.pathname === '/api/recent-documents' && request.method === 'GET') {
    if (staff.role === 'field') return json([]);
    const db = database(env);
    const held = heldSections(env);
    const collections = [
      ...(['admin', 'hr'].includes(staff.role) && !held.includes('offers') ? [offersCollection] : []),
      ...documentModules.filter(key => canReadModule(key, staff.role) && !held.includes(key)).map(key => 'portal_' + key),
    ];
    return json(await db.recentIssued(collections, 8));
  }
  if (url.pathname === '/api/delete') return deleteApi(request, env, staff);
  if (url.pathname === '/api/export-log' && request.method === 'POST') {
    // A downloaded report holds personal and payroll data, so who took which report is recorded in the Activity log.
    const { report, rows, files } = z.object({ report: z.string().regex(/^[a-z-]{2,30}$/), rows: z.number().int().min(0).max(10_000_000), files: z.number().int().min(1).max(50).optional() }).parse(await body(request));
    if (staff.role === 'tl' && report !== 'leave-requests' && !isTlRegister(report)) {
      throw new HttpError(403, 'This report is restricted for TL accounts.');
    }
    await database(env).commit([audit(staff, 'export-report', report, `${rows.toLocaleString('en-IN')} rows${files ? ` in ${files} files` : ''}`)]);
    return json({ logged: true });
  }
  const payroll = url.pathname.match(/^\/api\/payroll-runs\/([^/]+)$/);
  if (payroll) return payrollRun(request, env, staff, payroll[1]);
  if (url.pathname === '/api' + deployedEmployeesPath || /^\/api\/modules\/deployed-employees\/[0-9a-f-]{36}$/.test(url.pathname)) {
    return deployedEmployeesApi(request, env, staff, url);
  }
  if (url.pathname.startsWith('/api/modules/')) return moduleApi(request, env, staff);

  // Employee and offer registers are limited to HR and administrators.
  if (!['admin', 'hr'].includes(staff.role)) throw new HttpError(403, 'You do not have access to this register.');
  const db = database(env);
  if (url.pathname === '/api/employees/next-code' && request.method === 'GET') {
    return json({ code: await nextEmployeeCode(db) });
  }
  if (url.pathname === '/api/employees/code-availability' && request.method === 'GET') {
    const code = identifier.parse(url.searchParams.get('code'));
    const exclude = identifier.nullable().parse(url.searchParams.get('exclude')) ?? '';
    return json({ occupied: await employeeCodeInUse(db, code, exclude) });
  }
  const profile = url.pathname.match(/^\/api\/employees\/([^/]+)$/);
  if (profile) return employeeProfile(request, env, staff, profile[1]);

  if (url.pathname === '/api/employees') {
    if (request.method === 'GET') return json(await db.list<Employee>(employeeCollection, url.searchParams.get('cursor'), {
      search: url.searchParams.get('q'),
      employeeFilters: {
        model: url.searchParams.get('model'), status: url.searchParams.get('status'),
        payCollections: (url.searchParams.get('pay') === '1' || url.searchParams.has('model'))
          ? ['agreements', 'field-survey', 'political-survey-telecaller']
            .filter(module => !heldSections(env).includes(module)).map(module => 'portal_' + module)
          : undefined,
      },
    }));
    if (request.method === 'POST') {
      const { offerLetterDate, ...fields } = employeeSchema.extend({
        offerLetterDate: z.iso.date().optional(),
      }).parse(await body(request));
      const code = fields.code.toUpperCase();
      const id = await employeeRecordId(db, code);
      const { projectId, ...profileFields } = fields;
      let employee: Employee = { ...profileFields, code, id, revision: crypto.randomUUID() };
      if (employee.manualEngagementPay) employee.compensation = { model: 'fixed', base: 0, housing: 0, allowances: 0 };
      const assignments = [];
      if (projectId) {
        if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can assign employees.');
        const project = await db.get<ModuleRecord<'projects'>>('portal_projects', projectId);
        if (!project || heldSections(env).includes('projects')) throw new HttpError(404, 'Project was not found.');
        employee = { ...employee, projectId, project: project.data.title };
        const entryId = crypto.randomUUID();
        assignments.push({ collection: 'portalAssignments', id: entryId, data: {
          id: entryId, employeeId: id, employeeName: employee.name, projectId, projectTitle: employee.project,
          previousProjectId: null, assignedAt: new Date().toISOString(), assignedBy: staff.uid,
        } }, audit(staff, 'assign-employee', id));
      }
      const offer = employee.status === 'Active' && !employee.manualEngagementPay && !heldSections(env).includes('offers')
        ? createOfferDraft(employee, offerLetterDate ?? businessDate(), staff.uid) : null;
      try {
        await db.commit([
          { collection: employeeCollection, id, data: employee }, employmentEntry(staff, employee),
          audit(staff, 'add-employee', id), ...assignments,
          ...(offer ? [{ collection: offersCollection, id: offer.id, data: offer }, audit(staff, 'draft-offer', offer.id)] : []),
        ], guardEmployeeCode(db, code));
      } catch (error) {
        if (error instanceof WriteConflict) throw new HttpError(409, `Employee ID ${code} is already in use. Choose a different ID.`);
        throw error;
      }
      return json(employee, 201);
    }
  }
  const employeeDocuments = url.pathname.match(/^\/api\/employees\/([^/]+)\/documents$/);
  if (employeeDocuments && request.method === 'GET') {
    const id = identifier.parse(employeeDocuments[1]);
    if (!await db.get<Employee>(employeeCollection, id)) throw new HttpError(404, 'Employee was not found.');
    const archive = await db.issuedDocuments(id);
    // A section held back as "Coming soon" must not leak through an employee's list of issued documents either.
    const held = heldSections(env);
    return json({ items: held.includes('offers') ? [] : archive.items,
      documents: archive.documents.filter(record => (staff.role === 'admin' || record.module !== 'payslips') && !held.includes(record.module)) });
  }
  if (url.pathname === '/api/offers/options' && request.method === 'GET') {
    return json((await db.employeeChoices(employeeCollection, 'offers')).map(({ id, label }) => ({ id, label })));
  }
  const offerEmployeeOption = url.pathname.match(/^\/api\/offers\/options\/([^/]+)$/);
  if (offerEmployeeOption && request.method === 'GET') {
    const employee = await db.get<Employee>(employeeCollection, identifier.parse(offerEmployeeOption[1]));
    if (!employee) throw new HttpError(404, 'Employee was not found.');
    if (employee.data.status !== 'Active') throw new HttpError(409, 'This employee is not active.');
    return json(employee.data);
  }
  if (url.pathname === '/api/offers') {
    if (request.method === 'GET') {
      const salaryOffersOnly = url.searchParams.get('kind') === 'salary';
      if (url.searchParams.get('queue') === 'review') {
        const items = await db.query<Offer>(offersCollection, 'workflowState', offerReviewStates);
        return json({ items: items.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)), next: null });
      }
      const view = url.searchParams.get('view');
      return json(await db.list<Offer>(offersCollection, url.searchParams.get('cursor'), {
        salaryOffersOnly, search: url.searchParams.get('q'), voided: view === 'voided' ? true : undefined,
        documentHistory: view === 'history' ? true : view === 'current' ? false : undefined,
      }));
    }
    if (request.method === 'POST') {
      const draft = offerDraftSchema.parse(await body(request));
      let offer: Offer;
      if (draft.employeeId) {
        const employee = await db.get<Employee>(employeeCollection, draft.employeeId);
        if (!employee) throw new HttpError(404, 'Employee was not found.');
        if (employee.data.status !== 'Active') throw new HttpError(409, 'This employee is not active.');
        if (employee.data.manualEngagementPay && !draft.terms) {
          throw new HttpError(409, 'Enter the salary and terms for this offer.');
        }
        const terms = draft.terms;
        const snapshot = terms ? {
          ...employee.data, ...terms,
          projectId: terms.project === employee.data.project ? employee.data.projectId : undefined,
          manualEngagementPay: undefined,
        } : employee.data;
        if (draft.engagement) snapshot.compensation = { model: 'fixed', base: 0, housing: 0, allowances: 0 };
        offer = createOfferDraft(snapshot, draft.letterDate, staff.uid);
      } else if (draft.employee) {
        const fields = draft.employee;
        const match = await matchIssuedEmployee(db, fields);
        if (match.employee && match.employee.status !== 'Active') throw new HttpError(409, 'This employee is not active.');
        const code = match.employee?.code ?? fields.code.toUpperCase();
        const employee: Employee = { ...fields, id: crypto.randomUUID(), code, status: 'Active' };
        if (draft.engagement) employee.compensation = { model: 'fixed', base: 0, housing: 0, allowances: 0 };
        offer = { ...createOfferDraft(employee, draft.letterDate, staff.uid), employeePending: true };
      } else throw new HttpError(400, 'Select an employee or enter their details.');
      if (draft.engagement) offer.engagement = draft.engagement;
      await db.commit([{ collection: offersCollection, id: offer.id, data: offer }, audit(staff, 'draft-offer', offer.id)]);
      return json(offer, 201);
    }
  }
  const route = url.pathname.match(/^\/api\/offers\/([^/]+)\/(action|pdf|revision|record|file)$/);
  if (route) {
    const id = identifier.parse(route[1]);
    const operation = route[2];
    if (operation === 'revision' && request.method === 'POST') {
      return reviseDocument<Offer>(request, env, staff, offersCollection, id, async (source, draft) => {
        const employee = await db.get<Employee>(employeeCollection, source.employee.id);
        if (!employee) throw new HttpError(404, 'Employee was not found.');
        if (source.engagement) return {
          ...draft, employee: { ...source.employee, code: employee.data.code }, engagement: source.engagement,
          letterDate: businessDate(), template: 'offer-v2',
        };
        return { ...draft, employee: employee.data, letterDate: businessDate(), template: 'offer-v2' };
      });
    }
    if (operation === 'action' && request.method === 'POST') {
      const { action } = offerActionSchema.parse(await body(request));
      return json(await applyOfferAction(env, request, staff, id, action));
    }
    if (operation === 'file' && request.method === 'POST') {
      return json(await applyOfferAction(env, request, staff, id, 'issue', await readUpload(request)));
    }
    if ((operation === 'record' || operation === 'pdf') && request.method === 'GET') {
      const result = await db.get<Offer>(offersCollection, id);
      if (!result) throw new HttpError(404, 'Offer letter was not found.');
      const offer = result.data;
      if (operation === 'record') return json(offer);
      const headers = {
        ...noCache, 'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="AH-Offer-${offer.employee.code}-${id.slice(0, 8)}.pdf"`,
      };
      if (offer.state !== 'issued' && !serverPdf(env)) throw new HttpError(409, 'Drafts are previewed in your browser.');
      if (offer.state !== 'issued') return new Response(await offerBytes(env, request, offer, true), { headers });
      return new Response(await officialPdf(env, offer.objectKey, offer.checksum), { headers });
    }
  }
  return json({ error: 'API route was not found.' }, 404);
}

import { z, ZodError } from 'zod';

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      const shell = ['/', '/index.html', '/employee', '/employee/'].includes(url.pathname);
      const assetUrl = shell ? new URL('/', url) : url;
      const response = await env.ASSETS.fetch(new Request(assetUrl, request));
      if (!shell && response.ok) return response;
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', 'no-store');
      headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
      return new Response(response.body, { status: response.status, headers });
    }
    if (url.pathname === '/api/health' && request.method === 'GET') return health(env);
    try {
      return await api(request, env);
    } catch (error) {
      if (error instanceof UnsupportedDocumentText || error instanceof FieldSurveyOverflow) return json({ error: error.message }, 422);
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      if (error instanceof WriteConflict) return json({ error: 'This record changed. Refresh it and retry.' }, 409);
      if (error instanceof ZodError) {
        // Say what is wrong when the rule has its own wording ("Describe the additional deductions."), otherwise name the fields.
        const own = error.issues.filter(issue => issue.code === 'custom').map(issue => issue.message);
        const named = [...new Set(error.issues.filter(issue => issue.code !== 'custom').map(issue => String(issue.path[0] ?? '')).filter(Boolean))];
        const detail = own.length ? own.join(' ') : named.length ? `Check: ${named.join(', ')}.` : 'Check the information entered.';
        return json({ error: detail, fields: error.flatten().fieldErrors }, 400);
      }
      console.error('Portal API request failed', error instanceof Error ? error.name : 'Unknown error');
      return json({ error: 'The portal service is temporarily unavailable.' }, 503);
    }
  },
  async scheduled(event: ScheduledController, env: Env) {
    if (event.cron === '30 21 * * *') {
      await Promise.all([database(env).pruneAudit(auditCutoff()), retryPendingPdfDeletions(env)]);
    }
    else await closeDueEmployeeShifts(env);
  },
} satisfies ExportedHandler<Env>;

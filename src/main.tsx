import { createRoot } from 'react-dom/client';
import { App } from './App';
import './site.css';
import { lazy, Suspense } from 'react';

const EmployeePortal = lazy(() => import('./EmployeePortal'));
const employeeEntry = window.location.pathname.replace(/\/$/, '') === '/employee';

createRoot(document.getElementById('root')!).render(employeeEntry ? <Suspense fallback={<p role="status">Opening employee portal…</p>}><EmployeePortal/></Suspense> : <App/>);

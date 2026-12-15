import { createRoot } from 'react-dom/client';
import { App } from './App';
import './site.css';
import { lazy, Suspense } from 'react';
import { PortalLoading } from './LoadingIndicator';

const EmployeePortal = lazy(() => import('./EmployeePortal'));
const employeeEntry = window.location.pathname.replace(/\/$/, '') === '/employee';

createRoot(document.getElementById('root')!).render(employeeEntry ? <Suspense fallback={<PortalLoading label="Checking your session"/>}><EmployeePortal/></Suspense> : <App/>);

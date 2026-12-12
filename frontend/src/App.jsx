import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Spinner from './components/Spinner';
import AppLayout from './layouts/AppLayout';
import { AuthProvider, useAuth } from './modules/auth/AuthProvider';

const LoginPage = lazy(() => import('./modules/auth/LoginPage'));
const DashboardPage = lazy(() => import('./modules/dashboard/DashboardPage'));
const BranchesPage = lazy(() => import('./modules/branches/BranchesPage'));
const AcademicYearsPage = lazy(() => import('./modules/academic-years/AcademicYearsPage'));
const ClassesPage = lazy(() => import('./modules/classes/ClassesPage'));
const StudentsPage = lazy(() => import('./modules/students/StudentsPage'));
const BulkImportPage = lazy(() => import('./modules/students/BulkImportPage'));
const ParentsPage = lazy(() => import('./modules/parents/ParentsPage'));
const TransportPage = lazy(() => import('./modules/transport/TransportPage'));
const TransportLivePage = lazy(() => import('./modules/transport/TransportLivePage'));
const DriverTrackPage = lazy(() => import('./modules/transport/DriverTrackPage'));

function Guard({ permission, children }) {
  const { can } = useAuth();
  if (!can(permission)) return <Navigate to="/" replace />;
  return children;
}

function Protected() {
  const { ready, user } = useAuth();
  if (!ready) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner label="Checking session" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <AppLayout />;
}

export default function App() {
  return (
    <AuthProvider>
      <Suspense fallback={(
        <div className="grid min-h-screen place-items-center">
          <Spinner />
        </div>
      )}
      >
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/bus-track/:busId" element={<DriverTrackPage />} />
          <Route element={<Protected />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/branches" element={<Guard permission="branches:read"><BranchesPage /></Guard>} />
            <Route path="/academic-years" element={<Guard permission="academic_years:read"><AcademicYearsPage /></Guard>} />
            <Route path="/classes" element={<Guard permission="classes:read"><ClassesPage /></Guard>} />
            <Route path="/students" element={<Guard permission="students:read"><StudentsPage /></Guard>} />
            <Route path="/students/import" element={<Guard permission="students:write"><BulkImportPage /></Guard>} />
            <Route path="/parents" element={<Guard permission="parents:read"><ParentsPage /></Guard>} />
            <Route path="/transport" element={<Guard permission="transport:read"><TransportPage /></Guard>} />
            <Route path="/transport/live" element={<Guard permission="transport:read"><TransportLivePage /></Guard>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AuthProvider>
  );
}

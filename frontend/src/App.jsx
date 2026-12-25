import { useEffect, useRef } from 'react';
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import AuthPanel from './components/AuthPanel.jsx';
import Layout from './components/Layout.jsx';
import {
  AuthProvider,
  readStudentPreviewStorage,
  useAuth,
} from './context/AuthContext.jsx';
import {
  clearReturnPath,
  peekReturnPath,
  saveReturnPath,
} from './lib/navigation.js';
import { hasAnyPermission, isHeadAdmin } from './lib/permissions.js';
import ActivityPage from './pages/ActivityPage.jsx';
import AdminCheckinPage from './pages/AdminCheckinPage.jsx';
import AdminEventApplicantsPage from './pages/AdminEventApplicantsPage.jsx';
import AdminEventJudgingPage from './pages/AdminEventJudgingPage.jsx';
import AdminEventsPage from './pages/AdminEventsPage.jsx';
import AdminScanPage from './pages/AdminScanPage.jsx';
import AdminTeamPage from './pages/AdminTeamPage.jsx';
import AdminWorkshopBookingsPage from './pages/AdminWorkshopBookingsPage.jsx';
import AdminWorkshopsPage from './pages/AdminWorkshopsPage.jsx';
import AuthCallbackPage from './pages/AuthCallbackPage.jsx';
import EventDetailPage from './pages/EventDetailPage.jsx';
import EventsPage from './pages/EventsPage.jsx';
import HomePage from './pages/HomePage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import PrivacyPage from './pages/PrivacyPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import WorkshopDetailPage from './pages/WorkshopDetailPage.jsx';
import WorkshopsPage from './pages/WorkshopsPage.jsx';

function RequireProfileComplete({ children }) {
  const navigate = useNavigate();
  const {
    user,
    authLoading,
    profile,
    profileLoading,
    profileComplete,
    profileError,
    studentPreview,
  } = useAuth();

  const readyToRedirect =
    Boolean(user) &&
    !authLoading &&
    !profileLoading &&
    !profileError &&
    profileComplete === true;
  const redirectingRef = useRef(false);

  useEffect(() => {
    if (!readyToRedirect || redirectingRef.current) return;
    const savedPath = peekReturnPath();
    if (savedPath) {
      redirectingRef.current = true;
      clearReturnPath();
      navigate(savedPath, { replace: true });
    }
  }, [readyToRedirect, navigate]);

  if (
    authLoading ||
    (user && (profileLoading || (profileComplete === null && !profileError)))
  ) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Campus Desk</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Checking your session.</p>
        </div>
      </section>
    );
  }

  if (user && !profileError && profileComplete === false) {
    return <Navigate to="/profile" replace />;
  }

  // Head admin lands straight on /admin/workshops unless previewing the student site
  // or returning to a saved check-in link.
  if (
    user &&
    !profileError &&
    isHeadAdmin(profile) &&
    !studentPreview &&
    !readStudentPreviewStorage() &&
    !redirectingRef.current &&
    !peekReturnPath()
  ) {
    return <Navigate to="/admin/workshops" replace />;
  }

  return children;
}

function RequireStudent({ children }) {
  const {
    user,
    authLoading,
    profileLoading,
    profileComplete,
    profileError,
    refreshProfile,
  } = useAuth();

  if (authLoading || (user && profileLoading)) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Checking your account status.</p>
        </div>
      </section>
    );
  }

  if (!user) {
    return (
      <AuthPanel
        title="Sign in required"
        subtitle="Sign in or create an account and complete your profile to continue."
      />
    );
  }

  if (profileError) {
    return (
      <section className="card" role="alert">
        <div className="card-header">
          <h1 className="card-title">Could not verify profile</h1>
          <span className="status-badge status-error">
            <span className="status-dot" aria-hidden="true" />
            Error
          </span>
        </div>
        <div className="card-body">
          <p>{profileError}</p>
        </div>
        <div className="card-footer">
          <button type="button" className="btn btn-primary" onClick={refreshProfile}>
            Retry
          </button>
        </div>
      </section>
    );
  }

  if (profileComplete === false) {
    return <Navigate to="/profile" replace />;
  }

  return children;
}

function AccessGate({ check, message, saveIntendedPath = false, children }) {
  const location = useLocation();
  const {
    user,
    authLoading,
    profile,
    profileLoading,
    profileError,
    refreshProfile,
  } = useAuth();

  const currentPath = `${location.pathname}${location.search}`;

  useEffect(() => {
    if (!saveIntendedPath || authLoading) return;
    if (!user) {
      saveReturnPath(currentPath);
    } else if (!profileLoading && !profileError) {
      clearReturnPath();
    }
  }, [saveIntendedPath, authLoading, user, profileLoading, profileError, currentPath]);

  if (authLoading || (user && profileLoading)) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Checking access</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Verifying your permissions.</p>
        </div>
      </section>
    );
  }

  if (!user) {
    return (
      <AuthPanel
        title="Team sign-in required"
        subtitle="Sign in with an authorised team account to continue."
      />
    );
  }

  if (profileError) {
    return (
      <section className="card" role="alert">
        <div className="card-header">
          <h1 className="card-title">Could not verify access</h1>
          <span className="status-badge status-error">
            <span className="status-dot" aria-hidden="true" />
            Error
          </span>
        </div>
        <div className="card-body">
          <p>{profileError}</p>
        </div>
        <div className="card-footer">
          <button type="button" className="btn btn-primary" onClick={refreshProfile}>
            Retry
          </button>
        </div>
      </section>
    );
  }

  if (!check(profile)) {
    return (
      <section className="card" role="alert">
        <div className="card-header">
          <h1 className="card-title">Access denied</h1>
          <span className="status-badge status-error">
            <span className="status-dot" aria-hidden="true" />
            403
          </span>
        </div>
        <div className="card-body">
          <p>{message}</p>
        </div>
        <div className="card-footer">
          <Link to="/" className="btn">
            Back to home
          </Link>
        </div>
      </section>
    );
  }

  return children;
}

function RequirePermission({ permissions, saveIntendedPath = false, children }) {
  return (
    <AccessGate
      check={(profile) => hasAnyPermission(profile, permissions)}
      message="You do not have permission to view this section."
      saveIntendedPath={saveIntendedPath}
    >
      {children}
    </AccessGate>
  );
}

function RequireAdmin({ children }) {
  return (
    <AccessGate
      check={isHeadAdmin}
      message="Only the head admin can manage team roles."
    >
      {children}
    </AccessGate>
  );
}

function ConfigErrorScreen({ message }) {
  return (
    <div className="shell">
      <main className="main">
        <section className="card" role="alert">
          <div className="card-header">
            <h1 className="card-title">Configuration required</h1>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Error
            </span>
          </div>
          <div className="card-body">
            <p>{message}</p>
          </div>
        </section>
      </main>
    </div>
  );
}

function AppRoutes() {
  const { configError } = useAuth();

  if (configError) {
    return <ConfigErrorScreen message={configError} />;
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route
          path="/"
          element={
            <RequireProfileComplete>
              <HomePage />
            </RequireProfileComplete>
          }
        />
        <Route
          path="/workshops"
          element={
            <RequireStudent>
              <WorkshopsPage />
            </RequireStudent>
          }
        />
        <Route
          path="/workshops/:workshopId"
          element={
            <RequireStudent>
              <WorkshopDetailPage />
            </RequireStudent>
          }
        />
        <Route
          path="/events"
          element={
            <RequireStudent>
              <EventsPage />
            </RequireStudent>
          }
        />
        <Route
          path="/events/:eventId"
          element={
            <RequireStudent>
              <EventDetailPage />
            </RequireStudent>
          }
        />
        <Route
          path="/activity"
          element={
            <RequireStudent>
              <ActivityPage />
            </RequireStudent>
          }
        />
        <Route
          path="/admin/workshops"
          element={
            <RequirePermission
              permissions={['manage_workshops', 'manage_bookings']}
            >
              <AdminWorkshopsPage />
            </RequirePermission>
          }
        />
        <Route
          path="/admin/workshops/:workshopId/bookings"
          element={
            <RequirePermission permissions={['manage_bookings']}>
              <AdminWorkshopBookingsPage />
            </RequirePermission>
          }
        />
        <Route
          path="/admin/checkin/:bookingId"
          element={
            <RequirePermission permissions={['manage_bookings']} saveIntendedPath>
              <AdminCheckinPage />
            </RequirePermission>
          }
        />
        <Route
          path="/admin/workshops/:workshopId/scan"
          element={
            <RequirePermission permissions={['manage_bookings']}>
              <AdminScanPage />
            </RequirePermission>
          }
        />
        <Route
          path="/admin/events"
          element={
            <RequirePermission
              permissions={['manage_events', 'judge_entries', 'publish_results']}
            >
              <AdminEventsPage />
            </RequirePermission>
          }
        />
        <Route
          path="/admin/events/:eventId/applicants"
          element={
            <RequirePermission permissions={['manage_events']}>
              <AdminEventApplicantsPage />
            </RequirePermission>
          }
        />
        <Route
          path="/admin/events/:eventId/judging"
          element={
            <RequirePermission
              permissions={['judge_entries', 'publish_results']}
            >
              <AdminEventJudgingPage />
            </RequirePermission>
          }
        />
        <Route
          path="/admin/team"
          element={
            <RequireAdmin>
              <AdminTeamPage />
            </RequireAdmin>
          }
        />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

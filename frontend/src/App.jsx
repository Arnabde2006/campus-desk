import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import ActivityPage from './pages/ActivityPage.jsx';
import AdminEventApplicantsPage from './pages/AdminEventApplicantsPage.jsx';
import AdminEventJudgingPage from './pages/AdminEventJudgingPage.jsx';
import AdminEventsPage from './pages/AdminEventsPage.jsx';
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
  const { user, authLoading, profileLoading, profileComplete, profileError } =
    useAuth();

  if (
    !authLoading &&
    user &&
    !profileLoading &&
    !profileError &&
    profileComplete === false
  ) {
    return <Navigate to="/profile" replace />;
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
    signingIn,
    signInWithGoogle,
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
      <section className="card">
        <div className="card-header">
          <h1 className="card-title">Sign in required</h1>
        </div>
        <div className="card-body">
          <p style={{ marginTop: 0 }}>
            Sign in with Google and complete your profile to view workshops.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={signInWithGoogle}
            disabled={signingIn}
          >
            {signingIn ? 'Redirecting to Google...' : 'Continue with Google'}
          </button>
        </div>
      </section>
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

function RequireAdmin({ children }) {
  const {
    user,
    authLoading,
    profile,
    profileLoading,
    profileError,
    signingIn,
    signInWithGoogle,
    refreshProfile,
  } = useAuth();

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
      <section className="card">
        <div className="card-header">
          <h1 className="card-title">Sign in required</h1>
        </div>
        <div className="card-body">
          <p style={{ marginTop: 0 }}>
            Sign in with an admin Google account to continue.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={signInWithGoogle}
            disabled={signingIn}
          >
            {signingIn ? 'Redirecting to Google...' : 'Continue with Google'}
          </button>
        </div>
      </section>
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

  if (profile?.role !== 'admin') {
    return (
      <section className="card" role="alert">
        <div className="card-header">
          <h1 className="card-title">Admin access required</h1>
          <span className="status-badge status-error">
            <span className="status-dot" aria-hidden="true" />
            403
          </span>
        </div>
        <div className="card-body">
          <p>You do not have permission to view this page.</p>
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
            <RequireAdmin>
              <AdminWorkshopsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/workshops/:workshopId/bookings"
          element={
            <RequireAdmin>
              <AdminWorkshopBookingsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/events"
          element={
            <RequireAdmin>
              <AdminEventsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/events/:eventId/applicants"
          element={
            <RequireAdmin>
              <AdminEventApplicantsPage />
            </RequireAdmin>
          }
        />
        <Route
          path="/admin/events/:eventId/judging"
          element={
            <RequireAdmin>
              <AdminEventJudgingPage />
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

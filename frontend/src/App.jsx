import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import AuthCallbackPage from './pages/AuthCallbackPage.jsx';
import HomePage from './pages/HomePage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import PrivacyPage from './pages/PrivacyPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';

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

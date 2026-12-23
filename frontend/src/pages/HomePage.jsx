import { Link } from 'react-router-dom';
import AuthPanel from '../components/AuthPanel.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  firstAdminRoute,
  hasAnyAdminAccess,
  isHeadAdmin,
} from '../lib/permissions.js';

export default function HomePage() {
  const {
    user,
    authLoading,
    profile,
    profileLoading,
    profileError,
    refreshProfile,
  } = useAuth();

  if (authLoading || (user && profileLoading)) {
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

  const isAdminUser = isHeadAdmin(profile);
  const isCoordinator = profile?.role === 'coordinator';
  const isTeamMember = isAdminUser || isCoordinator;
  const showAdminButton = isTeamMember && hasAnyAdminAccess(profile);

  return (
    <div className="stack">
      <section>
        <h1 className="page-title">Campus Desk</h1>
        <p className="page-lead">
          {user
            ? 'One place for college workshop seat booking and event submissions.'
            : 'One place for college workshop seat booking and event submissions. Sign in or create an account to set up your student profile.'}
        </p>

        {user && profileError ? (
          <div className="card" role="alert">
            <div className="card-header">
              <h2 className="card-title">Could not load your profile</h2>
              <span className="status-badge status-error">
                <span className="status-dot" aria-hidden="true" />
                Error
              </span>
            </div>
            <div className="card-body">
              <p>{profileError}</p>
            </div>
            <div className="card-footer">
              <button
                type="button"
                className="btn btn-primary"
                onClick={refreshProfile}
              >
                Retry
              </button>
            </div>
          </div>
        ) : user && profile ? (
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Welcome back, {profile.name}</h2>
              <span className="status-badge status-ok">
                <span className="status-dot" aria-hidden="true" />
                Signed in
              </span>
            </div>
            <div className="card-body">
              <dl className="kv-grid">
                {isTeamMember ? (
                  <div className="kv-row">
                    <dt className="kv-label">Role</dt>
                    <dd className="kv-value">
                      {isAdminUser ? 'Head admin' : 'Coordinator'}
                    </dd>
                  </div>
                ) : (
                  <>
                    <div className="kv-row">
                      <dt className="kv-label">Roll number</dt>
                      <dd className="kv-value mono">{profile.roll_no}</dd>
                    </div>
                    <div className="kv-row">
                      <dt className="kv-label">Department</dt>
                      <dd className="kv-value">{profile.department}</dd>
                    </div>
                    <div className="kv-row">
                      <dt className="kv-label">Year</dt>
                      <dd className="kv-value">{profile.year}</dd>
                    </div>
                  </>
                )}
              </dl>
            </div>
            <div className="card-footer">
              <div className="btn-row">
                {showAdminButton ? (
                  <>
                    <Link
                      to={firstAdminRoute(profile)}
                      className="btn btn-primary"
                    >
                      Open admin panel
                    </Link>
                    <Link to="/workshops" className="btn">
                      Browse workshops
                    </Link>
                  </>
                ) : (
                  <Link to="/workshops" className="btn btn-primary">
                    Browse workshops
                  </Link>
                )}
                <Link to="/events" className="btn">
                  Browse events
                </Link>
                <Link to="/activity" className="btn">
                  My activity
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <AuthPanel />
        )}
      </section>

      <section className="feature-list" aria-label="Campus Desk modules">
        <Link to="/workshops" className="feature-item feature-link">
          <h2>Workshops</h2>
          <p>
            Browse upcoming workshops, check seat availability in IST, and track
            your booking status.
          </p>
          <span className="feature-cta">View</span>
        </Link>
        <Link to="/events" className="feature-item feature-link">
          <h2>Event submissions</h2>
          <p>
            Apply before submissions open, upload entries for blind judging, and
            check published results.
          </p>
          <span className="feature-cta">View</span>
        </Link>
      </section>
    </div>
  );
}

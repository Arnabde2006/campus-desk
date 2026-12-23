import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function HomePage() {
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

  return (
    <div className="stack">
      <section>
        <h1 className="page-title">Campus Desk</h1>
        <p className="page-lead">
          One place for college workshop seat booking and event submissions.
          Sign in with Google to set up your student profile.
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
              </dl>
            </div>
            <div className="card-footer">
              <div className="btn-row">
                <Link to="/workshops" className="btn btn-primary">
                  Browse workshops
                </Link>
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
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Student sign-in</h2>
            </div>
            <div className="card-body">
              <p style={{ marginTop: 0 }}>
                Use your Google account to create and manage your Campus Desk
                profile.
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
          </div>
        )}
      </section>

      <section className="feature-list" aria-label="Planned modules">
        <article className="feature-item">
          <h2>Workshops</h2>
          <p>
            Browse upcoming workshops, check seat availability in IST, and track
            your booking status.
          </p>
        </article>
        <article className="feature-item">
          <h2>Event submissions</h2>
          <p>
            Apply before submissions open, upload entries for blind judging, and
            check published results.
          </p>
        </article>
      </section>
    </div>
  );
}

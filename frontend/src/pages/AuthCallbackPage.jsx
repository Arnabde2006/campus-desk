import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  readStudentPreviewStorage,
  useAuth,
} from '../context/AuthContext.jsx';
import { consumeReturnPath } from '../lib/navigation.js';
import { isHeadAdmin } from '../lib/permissions.js';

export default function AuthCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    user,
    authLoading,
    profile,
    profileComplete,
    profileLoading,
    profileError,
    studentPreview,
    refreshProfile,
  } = useAuth();

  const [callbackError, setCallbackError] = useState(null);
  const [timedOut, setTimedOut] = useState(false);
  const redirectedRef = useRef(false);

  const oauthError =
    searchParams.get('error_description') || searchParams.get('error');
  const hasCode = Boolean(searchParams.get('code'));

  useEffect(() => {
    if (oauthError) {
      setCallbackError(oauthError);
      return undefined;
    }

    if (user || authLoading) {
      return undefined;
    }

    // Give supabase-js PKCE URL detection a brief moment if returning with a code.
    const timeoutMs = hasCode ? 4000 : 1200;
    const timer = window.setTimeout(() => {
      setTimedOut(true);
    }, timeoutMs);

    return () => window.clearTimeout(timer);
  }, [oauthError, user, authLoading, hasCode]);

  useEffect(() => {
    if (
      redirectedRef.current ||
      oauthError ||
      authLoading ||
      !user ||
      profileLoading ||
      profileError ||
      profileComplete === null
    ) {
      return;
    }

    redirectedRef.current = true;
    if (profileComplete === false) {
      navigate('/profile', { replace: true });
      return;
    }

    const returnPath = consumeReturnPath();
    if (returnPath) {
      navigate(returnPath, { replace: true });
    } else if (
      isHeadAdmin(profile) &&
      !studentPreview &&
      !readStudentPreviewStorage()
    ) {
      navigate('/admin/workshops', { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  }, [
    oauthError,
    authLoading,
    user,
    profile,
    profileLoading,
    profileComplete,
    profileError,
    studentPreview,
    navigate,
  ]);

  if (callbackError) {
    return (
      <section className="card">
        <div className="card-header">
          <h1 className="card-title">Sign-in failed</h1>
          <span className="status-badge status-error">
            <span className="status-dot" aria-hidden="true" />
            Error
          </span>
        </div>
        <div className="card-body">
          <p>{callbackError}</p>
        </div>
        <div className="card-footer">
          <Link to="/" className="btn">
            Back to home
          </Link>
        </div>
      </section>
    );
  }

  if (profileError && user) {
    return (
      <section className="card">
        <div className="card-header">
          <h1 className="card-title">Could not load profile</h1>
          <span className="status-badge status-error">
            <span className="status-dot" aria-hidden="true" />
            Error
          </span>
        </div>
        <div className="card-body">
          <p>{profileError}</p>
        </div>
        <div className="card-footer">
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={refreshProfile}>
              Retry
            </button>
            <Link to="/" className="btn">
              Back to home
            </Link>
          </div>
        </div>
      </section>
    );
  }

  if (timedOut && !user) {
    return (
      <section className="card">
        <div className="card-header">
          <h1 className="card-title">No active sign-in session</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Notice
          </span>
        </div>
        <div className="card-body">
          <p>
            Google sign-in did not complete or the link has already been used.
            Return home and try signing in again.
          </p>
        </div>
        <div className="card-footer">
          <Link to="/" className="btn btn-primary">
            Back to home
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="card" aria-live="polite">
      <div className="card-header">
        <h1 className="card-title">Completing sign-in</h1>
        <span className="status-badge status-pending">
          <span className="status-dot" aria-hidden="true" />
          Loading
        </span>
      </div>
      <div className="card-body">
        <p>Verifying your Google account and loading your Campus Desk profile.</p>
      </div>
    </section>
  );
}

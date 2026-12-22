import { useCallback, useEffect, useState } from 'react';
import './App.css';

const HEALTH_ENDPOINT = '/api/health';

function parseErrorMessage(payload, status) {
  if (payload && typeof payload === 'object' && payload.error) {
    const { code, message } = payload.error;
    if (message && code) {
      return `${message} (${code})`;
    }
    if (message) {
      return message;
    }
  }
  return `Health check returned HTTP ${status}.`;
}

export default function App() {
  const [state, setState] = useState({
    phase: 'loading',
    httpStatus: null,
    database: null,
    message: 'Checking backend and database connectivity.',
    checkedAt: null,
  });

  const runHealthCheck = useCallback(async (signal) => {
    setState({
      phase: 'loading',
      httpStatus: null,
      database: null,
      message: 'Checking backend and database connectivity.',
      checkedAt: null,
    });

    try {
      const response = await fetch(HEALTH_ENDPOINT, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });

      let payload = null;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        payload = await response.json();
      }

      const checkedAt = new Date().toLocaleTimeString();

      if (!response.ok) {
        setState({
          phase: 'error',
          httpStatus: response.status,
          database: 'unavailable',
          message: parseErrorMessage(payload, response.status),
          checkedAt,
        });
        return;
      }

      setState({
        phase: 'ok',
        httpStatus: response.status,
        database: payload?.database ?? 'unknown',
        message: 'Backend API responded and confirmed database connectivity.',
        checkedAt,
      });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return;
      }
      setState({
        phase: 'error',
        httpStatus: null,
        database: 'unreachable',
        message: 'Could not reach the backend API. Confirm FastAPI is running on port 8000.',
        checkedAt: new Date().toLocaleTimeString(),
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    runHealthCheck(controller.signal);
    return () => controller.abort();
  }, [runHealthCheck]);

  const badgeLabel =
    state.phase === 'loading'
      ? 'CHECKING'
      : state.phase === 'ok'
        ? 'HEALTHY'
        : 'ERROR';

  return (
    <div className="page">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>Campus Desk</span>
          </div>
          <span className="env-tag">foundation</span>
        </div>
      </header>

      <main className="main">
        <p className="eyebrow">System Setup</p>
        <h1 className="title">Workshop Booking &amp; Event Submissions</h1>
        <p className="subtitle">
          Project foundation is active. Login, booking, submission, and admin
          workflows are intentionally not enabled yet.
        </p>

        <section className="card" aria-live="polite">
          <div className="card-header">
            <h2 className="card-title">API &amp; Database Health</h2>
            <span className={`status-badge status-${state.phase}`}>
              <span className="status-dot" aria-hidden="true" />
              {badgeLabel}
            </span>
          </div>

          <div className="card-body">
            <p className="status-message">{state.message}</p>

            <dl className="kv-grid">
              <dt className="kv-label">Endpoint</dt>
              <dd className="kv-value">GET {HEALTH_ENDPOINT}</dd>

              <dt className="kv-label">HTTP status</dt>
              <dd className="kv-value">
                {state.httpStatus === null ? '-' : String(state.httpStatus)}
              </dd>

              <dt className="kv-label">Database</dt>
              <dd className="kv-value">
                {state.database === null ? '-' : state.database}
              </dd>
            </dl>
          </div>

          <div className="card-footer">
            <p className="meta-note">
              {state.checkedAt ? `Last checked ${state.checkedAt}` : 'Pending response'}
            </p>
            <button
              type="button"
              className="btn"
              disabled={state.phase === 'loading'}
              onClick={() => runHealthCheck()}
            >
              {state.phase === 'loading' ? 'Checking...' : 'Retry check'}
            </button>
          </div>
        </section>
      </main>

      <footer className="footer">Campus Desk — React + Vite / FastAPI / Supabase PostgreSQL</footer>
    </div>
  );
}

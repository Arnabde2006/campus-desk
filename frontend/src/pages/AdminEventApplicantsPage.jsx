import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { listAdminEventApplicants } from '../lib/api.js';
import { formatIstDateTime } from '../lib/time.js';
import '../styles/workshops.css';

export default function AdminEventApplicantsPage() {
  const { eventId } = useParams();
  const { accessToken } = useAuth();
  const [eventData, setEventData] = useState(null);
  const [applicants, setApplicants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken || !eventId) return;
      setLoading(true);
      setError(null);
      try {
        const result = await listAdminEventApplicants(
          accessToken,
          eventId,
          signal
        );
        setEventData(result.event || null);
        setApplicants(result.applicants || []);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load applicants.');
      } finally {
        if (!signal || !signal.aborted) {
          setLoading(false);
        }
      }
    },
    [accessToken, eventId]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (loading) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading applicants</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Loading event applicants.</p>
        </div>
      </section>
    );
  }

  if (error || !eventData) {
    return (
      <div>
        <Link to="/admin/events" className="back-link">
          Back to admin events
        </Link>
        <section className="card" role="alert">
          <div className="card-header">
            <h1 className="card-title">Could not load applicants</h1>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Error
            </span>
          </div>
          <div className="card-body">
            <p>{error || 'Event not found.'}</p>
          </div>
          <div className="card-footer">
            <button type="button" className="btn btn-primary" onClick={() => load()}>
              Retry
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="stack">
      <div>
        <Link to="/admin/events" className="back-link">
          Back to admin events
        </Link>
        <h1 className="page-title">{eventData.title} — Applicants</h1>
        <p className="page-lead" style={{ marginBottom: 0 }}>
          {applicants.length} applicant(s). Judging stays blind on the Judging
          page until results are published.
        </p>
      </div>

      {applicants.length === 0 ? (
        <section className="card">
          <div className="card-body">
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              No students have applied to this event yet.
            </p>
          </div>
        </section>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Details</th>
                <th>Applied (IST)</th>
                <th>Submission</th>
              </tr>
            </thead>
            <tbody>
              {applicants.map((item) => (
                <tr key={item.application_id}>
                  <td>
                    <div className="cell-title">{item.student.name}</div>
                    <div className="cell-sub mono">{item.student.email}</div>
                  </td>
                  <td className="mono">
                    <div>
                      {item.student.roll_no || '-'} · Year{' '}
                      {item.student.year ?? '-'}
                    </div>
                    <div className="cell-sub">
                      {item.student.department || '-'} ·{' '}
                      {item.student.phone || '-'}
                    </div>
                  </td>
                  <td className="mono">{formatIstDateTime(item.applied_at)}</td>
                  <td>
                    {item.has_submitted ? (
                      <div>
                        <span className="status-badge status-ok">
                          <span className="status-dot" aria-hidden="true" />
                          Submitted
                        </span>
                        <div className="cell-sub mono">
                          {formatIstDateTime(item.submitted_at)}
                        </div>
                      </div>
                    ) : (
                      <span className="status-badge status-pending">
                        <span className="status-dot" aria-hidden="true" />
                        Pending
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

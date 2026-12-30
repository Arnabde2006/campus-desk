import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { listAdminEventApplicants } from '../lib/api.js';
import { formatIstDateTime } from '../lib/time.js';
import usePageTitle from '../lib/usePageTitle.js';
import '../styles/workshops.css';

export default function AdminEventApplicantsPage() {
  const { eventId } = useParams();
  const { accessToken } = useAuth();
  const [eventData, setEventData] = useState(null);
  const [applicants, setApplicants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  usePageTitle(
    eventData?.title ? `${eventData.title} Applicants` : 'Event Applicants'
  );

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
        <>
          <div className="responsive-cards">
            {applicants.map((item) => (
              <article key={item.student.email} className="card">
                <div className="card-header">
                  <div>
                    <div className="cell-title">{item.student.name}</div>
                    <div
                      className="cell-sub mono"
                      style={{ overflowWrap: 'anywhere' }}
                    >
                      {item.student.email}
                    </div>
                  </div>
                  {item.has_submitted ? (
                    <span className="status-badge status-ok">Submitted</span>
                  ) : (
                    <span className="status-badge status-pending">Pending</span>
                  )}
                </div>
                <div className="card-body">
                  <div
                    className="cell-sub mono"
                    style={{ marginTop: 0, overflowWrap: 'anywhere' }}
                  >
                    <div>
                      {item.student.roll_no || '-'} · Year{' '}
                      {item.student.year ?? '-'}
                    </div>
                    <div>
                      {item.student.department || '-'} ·{' '}
                      {item.student.phone || '-'}
                    </div>
                    <div>Applied: {formatIstDateTime(item.applied_at)}</div>
                    {item.has_submitted ? (
                      <div>Submitted: {formatIstDateTime(item.submitted_at)}</div>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>

          <div className="table-wrap responsive-table">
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
                  <tr key={item.student.email}>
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
                            Submitted
                          </span>
                          <div className="cell-sub mono">
                            {formatIstDateTime(item.submitted_at)}
                          </div>
                        </div>
                      ) : (
                        <span className="status-badge status-pending">
                          Pending
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

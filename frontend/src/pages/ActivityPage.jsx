import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import BookingStatusBadge from '../components/BookingStatusBadge.jsx';
import QrPass from '../components/QrPass.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { getMyActivity } from '../lib/api.js';
import { formatIstDateParts, formatIstDateTime } from '../lib/time.js';
import '../styles/workshops.css';

export default function ActivityPage() {
  const { accessToken } = useAuth();
  const [activity, setActivity] = useState({ bookings: [], applications: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const result = await getMyActivity(accessToken, signal);
        setActivity({
          bookings: result.bookings || [],
          applications: result.applications || [],
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load your activity.');
      } finally {
        if (!signal || !signal.aborted) {
          setLoading(false);
        }
      }
    },
    [accessToken]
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
          <h1 className="card-title">My Activity</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Loading your workshop bookings and event applications.</p>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="card" role="alert">
        <div className="card-header">
          <h1 className="card-title">Could not load activity</h1>
          <span className="status-badge status-error">
            <span className="status-dot" aria-hidden="true" />
            Error
          </span>
        </div>
        <div className="card-body">
          <p>{error}</p>
        </div>
        <div className="card-footer">
          <button type="button" className="btn btn-primary" onClick={() => load()}>
            Retry
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="stack">
      <section>
        <h1 className="page-title">My Activity</h1>
        <p className="page-lead">
          Your workshop bookings and event applications in one place. All times
          are in IST.
        </p>

        <h2 className="section-heading">Workshop bookings</h2>
        {activity.bookings.length === 0 ? (
          <div className="card">
            <div className="card-body">
              <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
                You have not booked any workshops yet.{' '}
                <Link to="/workshops" className="footer-link">
                  Browse workshops
                </Link>
              </p>
            </div>
          </div>
        ) : (
          <div className="ticket-list">
            {activity.bookings.map((item) => {
              const parts = formatIstDateParts(item.starts_at);
              const isConfirmed = item.status === 'confirmed';
              const rowContent = (
                <>
                  <div className="ticket-stub">
                    <div className="ticket-date-group">
                      <span className="ticket-day">{parts.day}</span>
                      <span className="ticket-month">{parts.month}</span>
                    </div>
                    <span className="ticket-time">{parts.time}</span>
                  </div>
                  <div className="ticket-body">
                    <div className="ticket-top">
                      <h3 className="ticket-title">{item.workshop_title}</h3>
                      <BookingStatusBadge status={item.status} />
                    </div>
                    <div className="ticket-meta">
                      <span>{item.venue}</span>
                      <span className="mono">
                        Booked {formatIstDateTime(item.booked_at)}
                      </span>
                    </div>
                  </div>
                </>
              );

              if (isConfirmed) {
                return (
                  <article key={item.booking_id} className="ticket-with-pass">
                    <Link
                      to={`/workshops/${item.workshop_id}`}
                      className="ticket-row"
                    >
                      {rowContent}
                    </Link>
                    <QrPass bookingId={item.booking_id} />
                  </article>
                );
              }

              return (
                <Link
                  key={item.booking_id}
                  to={`/workshops/${item.workshop_id}`}
                  className="ticket-row"
                >
                  {rowContent}
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="section-heading">Event applications</h2>
        {activity.applications.length === 0 ? (
          <div className="card">
            <div className="card-body">
              <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
                You have not applied to any events yet.{' '}
                <Link to="/events" className="footer-link">
                  Browse events
                </Link>
              </p>
            </div>
          </div>
        ) : (
          <div className="ticket-list">
            {activity.applications.map((item) => {
              const parts = formatIstDateParts(item.submissions_open_at);
              return (
                <Link
                  key={item.application_id}
                  to={`/events/${item.event_id}`}
                  className="ticket-row"
                >
                  <div className="ticket-stub">
                    <div className="ticket-date-group">
                      <span className="ticket-day">{parts.day}</span>
                      <span className="ticket-month">{parts.month}</span>
                    </div>
                    <span className="ticket-time">{parts.time}</span>
                  </div>
                  <div className="ticket-body">
                    <div className="ticket-top">
                      <h3 className="ticket-title">{item.event_title}</h3>
                      <div className="ticket-badges">
                        {item.results_published ? (
                          <span className="status-badge status-ok">
                            <span className="status-dot" aria-hidden="true" />
                            Results out
                          </span>
                        ) : item.has_submitted ? (
                          <span className="status-badge status-ok">
                            <span className="status-dot" aria-hidden="true" />
                            Submitted
                          </span>
                        ) : (
                          <span className="status-badge status-pending">
                            <span className="status-dot" aria-hidden="true" />
                            Applied
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="ticket-meta mono">
                      <span>
                        Closes {formatIstDateTime(item.submissions_close_at)}
                      </span>
                      {item.submitted_at ? (
                        <span>
                          Submitted {formatIstDateTime(item.submitted_at)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

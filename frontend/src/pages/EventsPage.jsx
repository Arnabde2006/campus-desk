import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { listEvents } from '../lib/api.js';
import { formatIstDateParts, formatIstDateTime } from '../lib/time.js';
import '../styles/workshops.css';

const PHASE_BADGE = {
  upcoming: { label: 'Upcoming', tone: 'pending' },
  open: { label: 'Open', tone: 'ok' },
  closed: { label: 'Closed', tone: 'error' },
  published: { label: 'Results out', tone: 'ok' },
};

function EventPhaseBadge({ phase }) {
  const meta = PHASE_BADGE[phase] || { label: phase, tone: 'pending' };
  return (
    <span className={`status-badge status-${meta.tone}`}>
      <span className="status-dot" aria-hidden="true" />
      {meta.label}
    </span>
  );
}

export default function EventsPage() {
  const { accessToken } = useAuth();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const result = await listEvents(accessToken, signal);
        setEvents(Array.isArray(result) ? result : []);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load events.');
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
          <h1 className="card-title">Events</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Loading events and submission windows.</p>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="card" role="alert">
        <div className="card-header">
          <h1 className="card-title">Could not load events</h1>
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
        <h1 className="page-title">Events</h1>
        <p className="page-lead">
          Apply before submissions open, then upload your entry before the close
          time. All times are in IST.
        </p>

        {events.length === 0 ? (
          <div className="card">
            <div className="card-body">
              <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
                No events are listed right now.
              </p>
            </div>
          </div>
        ) : (
          <div className="ticket-list">
            {events.map((eventItem) => {
              const parts = formatIstDateParts(eventItem.submissions_open_at);
              return (
                <Link
                  key={eventItem.id}
                  to={`/events/${eventItem.id}`}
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
                      <h2 className="ticket-title">{eventItem.title}</h2>
                      <div className="ticket-badges">
                        <EventPhaseBadge phase={eventItem.phase} />
                        {eventItem.submission ? (
                          <span className="tag-plain">Submitted</span>
                        ) : eventItem.application ? (
                          <span className="tag-plain">Applied</span>
                        ) : null}
                      </div>
                    </div>

                    <div className="ticket-meta mono">
                      <span>
                        Closes {formatIstDateTime(eventItem.submissions_close_at)}
                      </span>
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

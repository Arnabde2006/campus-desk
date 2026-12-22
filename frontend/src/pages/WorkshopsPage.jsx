import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import BookingStatusBadge from '../components/BookingStatusBadge.jsx';
import SeatProgressBar from '../components/SeatProgressBar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { listWorkshops } from '../lib/api.js';
import { formatIstDateParts } from '../lib/time.js';
import '../styles/workshops.css';

function WorkshopTicket({ workshop }) {
  const parts = formatIstDateParts(workshop.starts_at);
  const isFull = workshop.seats_left === 0;

  return (
    <Link to={`/workshops/${workshop.id}`} className="ticket-row">
      <div className="ticket-stub">
        <div className="ticket-date-group">
          <span className="ticket-day">{parts.day}</span>
          <span className="ticket-month">{parts.month}</span>
        </div>
        <span className="ticket-time">{parts.time}</span>
      </div>

      <div className="ticket-body">
        <div className="ticket-top">
          <h3 className="ticket-title">{workshop.title}</h3>
          <div className="ticket-badges">
            {workshop.my_booking ? (
              <BookingStatusBadge status={workshop.my_booking.status} />
            ) : !workshop.booking_open ? (
              <span className="status-badge status-error">
                <span className="status-dot" aria-hidden="true" />
                Closed
              </span>
            ) : isFull ? (
              <span className="status-badge status-pending">
                <span className="status-dot" aria-hidden="true" />
                Full
              </span>
            ) : null}
            <span className="tag-plain">{workshop.approval_mode}</span>
          </div>
        </div>

        <div className="ticket-meta">
          <span>{workshop.venue}</span>
          <span className="mono">
            {isFull ? 'Seats full' : `${workshop.seats_left} of ${workshop.seats_total} left`}
          </span>
        </div>

        <SeatProgressBar
          taken={workshop.seats_taken}
          total={workshop.seats_total}
          showLabel={false}
        />
      </div>
    </Link>
  );
}

export default function WorkshopsPage() {
  const { accessToken } = useAuth();
  const [data, setData] = useState({ upcoming: [], past_booked: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const result = await listWorkshops(accessToken, signal);
        setData({
          upcoming: result.upcoming || [],
          past_booked: result.past_booked || [],
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load workshops.');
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
          <h1 className="card-title">Workshops</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Loading workshops and seat availability.</p>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="card" role="alert">
        <div className="card-header">
          <h1 className="card-title">Could not load workshops</h1>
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
        <h1 className="page-title">Workshops</h1>
        <p className="page-lead">
          All times are shown in IST. Open a workshop to check details and seat
          availability.
        </p>

        <h2 className="section-heading">Upcoming workshops</h2>
        {data.upcoming.length === 0 ? (
          <div className="card">
            <div className="card-body">
              <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
                No upcoming workshops are scheduled right now.
              </p>
            </div>
          </div>
        ) : (
          <div className="ticket-list">
            {data.upcoming.map((workshop) => (
              <WorkshopTicket key={workshop.id} workshop={workshop} />
            ))}
          </div>
        )}
      </section>

      {data.past_booked.length > 0 ? (
        <section>
          <h2 className="section-heading">Past workshops you booked</h2>
          <div className="ticket-list">
            {data.past_booked.map((workshop) => (
              <WorkshopTicket key={workshop.id} workshop={workshop} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

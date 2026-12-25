import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import BookingStatusBadge, {
  getBookingStatusInfo,
} from '../components/BookingStatusBadge.jsx';
import QrPass from '../components/QrPass.jsx';
import SeatProgressBar from '../components/SeatProgressBar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  bookWorkshopSeat,
  cancelWorkshopBooking,
  getWorkshop,
} from '../lib/api.js';
import { downloadWorkshopIcs } from '../lib/calendar.js';
import { formatIstDateTime } from '../lib/time.js';
import '../styles/workshops.css';

function getActionConfig(workshop) {
  const status = workshop.my_booking?.status || null;
  const isFull = workshop.seats_left === 0;

  if (status === 'attended') {
    return { label: 'Attended', action: null, disabled: true, primary: false };
  }
  if (status === 'confirmed') {
    return { label: 'Cancel booking', action: 'cancel', disabled: false, primary: false };
  }
  if (status === 'pending') {
    return { label: 'Cancel request', action: 'cancel', disabled: false, primary: false };
  }
  if (status === 'waitlisted') {
    return { label: 'Leave waitlist', action: 'cancel', disabled: false, primary: false };
  }

  if (!workshop.booking_open) {
    return { label: 'Booking closed', action: null, disabled: true, primary: false };
  }

  if (workshop.approval_mode === 'manual') {
    return {
      label: status ? 'Request again' : 'Request seat',
      action: 'book',
      disabled: false,
      primary: true,
    };
  }

  if (isFull) {
    return {
      label: 'Join waitlist',
      action: 'book',
      disabled: false,
      primary: true,
    };
  }

  return {
    label: status ? 'Book again' : 'Book seat',
    action: 'book',
    disabled: false,
    primary: true,
  };
}

export default function WorkshopDetailPage() {
  const { workshopId } = useParams();
  const { accessToken } = useAuth();

  const [workshop, setWorkshop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [acting, setActing] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [actionNotice, setActionNotice] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken || !workshopId) return;
      setLoading(true);
      setError(null);
      try {
        const result = await getWorkshop(accessToken, workshopId, signal);
        setWorkshop(result);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load workshop details.');
      } finally {
        if (!signal || !signal.aborted) {
          setLoading(false);
        }
      }
    },
    [accessToken, workshopId]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function handleAction(actionType) {
    if (!workshop || !actionType) return;
    if (actionType === 'cancel' && !confirmingCancel) {
      setActionNotice(null);
      setConfirmingCancel(true);
      return;
    }

    setActing(true);
    setActionNotice(null);

    try {
      let result = null;
      if (actionType === 'book') {
        result = await bookWorkshopSeat(accessToken, workshop.id);
        const statusMsg =
          result?.status === 'confirmed'
            ? "You have a seat. We'll see you at the venue."
            : result?.status === 'waitlisted'
              ? "You're on the waitlist. If a seat opens before the workshop starts, you may be confirmed automatically."
              : result?.status === 'pending'
                ? 'Waiting for approval. An admin will review your request and update your status here.'
                : 'Your booking has been updated.';
        setActionNotice({ tone: 'ok', message: statusMsg });
      } else {
        await cancelWorkshopBooking(accessToken, workshop.id);
        setConfirmingCancel(false);
        setActionNotice({
          tone: 'ok',
          message:
            'Booking cancelled. You can book again while booking is open.',
        });
      }
      await load();
    } catch (err) {
      setConfirmingCancel(false);
      setActionNotice({
        tone: 'error',
        message: err?.message || 'Could not complete that action.',
      });
      await load();
    } finally {
      setActing(false);
    }
  }

  if (loading) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading workshop</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Fetching workshop schedule and seat status.</p>
        </div>
      </section>
    );
  }

  if (error || !workshop) {
    return (
      <div>
        <Link to="/workshops" className="back-link">
          Back to workshops
        </Link>
        <section className="card" role="alert">
          <div className="card-header">
            <h1 className="card-title">Workshop unavailable</h1>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Error
            </span>
          </div>
          <div className="card-body">
            <p>{error || 'Workshop not found.'}</p>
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

  const isFull = workshop.seats_left === 0;
  const action = getActionConfig(workshop);
  const statusInfo = workshop.my_booking
    ? getBookingStatusInfo(workshop.my_booking.status)
    : null;

  return (
    <div className="stack">
      <div>
        <Link to="/workshops" className="back-link">
          Back to workshops
        </Link>

        <h1 className="page-title">{workshop.title}</h1>
        <div className="ticket-badges" style={{ marginBottom: '16px' }}>
          {workshop.my_booking ? (
            <BookingStatusBadge status={workshop.my_booking.status} />
          ) : null}
          {!workshop.booking_open ? (
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Booking closed
            </span>
          ) : isFull ? (
            <span className="status-badge status-pending">
              <span className="status-dot" aria-hidden="true" />
              Seats full
            </span>
          ) : null}
          <span className="tag-plain">
            {workshop.approval_mode === 'auto' ? 'Auto approval' : 'Manual approval'}
          </span>
        </div>

        {actionNotice ? (
          <div
            className={`banner banner-${actionNotice.tone}`}
            role="status"
          >
            {actionNotice.message}
          </div>
        ) : null}

        {statusInfo ? (
          <div className={`banner banner-${statusInfo.tone}`} role="status">
            <strong>{statusInfo.headline}.</strong> {statusInfo.nextStep}
          </div>
        ) : null}

        {workshop.my_booking?.status === 'confirmed' ? (
          <div style={{ marginBottom: '16px' }}>
            <QrPass bookingId={workshop.my_booking.id} />
          </div>
        ) : null}

        <article className="card">
          <div className="card-header">
            <h2 className="card-title">Workshop details</h2>
          </div>

          <div className="card-body">
            {workshop.description ? (
              <p className="workshop-description" style={{ marginBottom: '18px' }}>
                {workshop.description}
              </p>
            ) : null}

            <dl className="kv-grid">
              <div className="kv-row">
                <dt className="kv-label">Venue</dt>
                <dd className="kv-value">{workshop.venue}</dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Starts at (IST)</dt>
                <dd className="kv-value mono">
                  {formatIstDateTime(workshop.starts_at)}
                </dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Booking closes (IST)</dt>
                <dd className="kv-value mono">
                  {formatIstDateTime(workshop.booking_closes_at)}
                </dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Seats</dt>
                <dd className="kv-value">
                  <SeatProgressBar
                    taken={workshop.seats_taken}
                    total={workshop.seats_total}
                  />
                </dd>
              </div>
              {workshop.my_booking ? (
                <div className="kv-row">
                  <dt className="kv-label">Your status</dt>
                  <dd className="kv-value">
                    <strong>{statusInfo.headline}</strong>
                    <div className="cell-sub mono">
                      Updated {formatIstDateTime(workshop.my_booking.created_at)}
                    </div>
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          <div className="card-footer">
            {confirmingCancel ? (
              <div className="btn-row" role="group" aria-label="Confirm cancellation">
                <span style={{ fontSize: '13px', color: 'var(--ink)' }}>
                  {workshop.my_booking?.status === 'confirmed'
                    ? 'Cancel your confirmed seat?'
                    : workshop.my_booking?.status === 'waitlisted'
                      ? 'Leave the waitlist?'
                      : 'Cancel this request?'}
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={acting}
                  onClick={() => handleAction('cancel')}
                >
                  {acting ? 'Cancelling...' : 'Confirm cancel'}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={acting}
                  onClick={() => setConfirmingCancel(false)}
                >
                  Keep booking
                </button>
              </div>
            ) : (
              <div className="btn-row">
                <button
                  type="button"
                  className={`btn${action.primary ? ' btn-primary' : ''}`}
                  disabled={action.disabled || acting}
                  onClick={() => handleAction(action.action)}
                >
                  {acting ? 'Working...' : action.label}
                </button>
                {workshop.my_booking?.status === 'confirmed' ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => downloadWorkshopIcs(workshop)}
                  >
                    Add to calendar
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}

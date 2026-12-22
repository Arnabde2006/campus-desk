import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import BookingStatusBadge from '../components/BookingStatusBadge.jsx';
import SeatProgressBar from '../components/SeatProgressBar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  approveAdminBooking,
  listAdminWorkshopBookings,
  rejectAdminBooking,
} from '../lib/api.js';
import { formatIstDateTime } from '../lib/time.js';
import '../styles/workshops.css';

export default function AdminWorkshopBookingsPage() {
  const { workshopId } = useParams();
  const { accessToken } = useAuth();

  const [workshop, setWorkshop] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [actingId, setActingId] = useState(null);
  const [confirmRejectId, setConfirmRejectId] = useState(null);
  const [actionNotice, setActionNotice] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken || !workshopId) return;
      setLoading(true);
      setError(null);
      try {
        const result = await listAdminWorkshopBookings(
          accessToken,
          workshopId,
          signal
        );
        setWorkshop(result.workshop || null);
        setBookings(result.bookings || []);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setError(err?.message || 'Could not load workshop bookings.');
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

  async function handleBookingAction(bookingId, action) {
    setActingId(bookingId);
    setActionNotice(null);
    try {
      if (action === 'approve') {
        await approveAdminBooking(accessToken, bookingId);
        setActionNotice({ tone: 'ok', message: 'Booking approved.' });
      } else {
        const result = await rejectAdminBooking(accessToken, bookingId);
        setConfirmRejectId(null);
        const promoted = Number(result?.promoted || 0);
        setActionNotice({
          tone: 'ok',
          message:
            promoted > 0
              ? `Booking rejected. Promoted ${promoted} student(s) from the waitlist.`
              : 'Booking rejected.',
        });
      }
      await load();
    } catch (err) {
      setConfirmRejectId(null);
      setActionNotice({
        tone: 'error',
        message: err?.message || 'Could not update booking.',
      });
      await load();
    } finally {
      setActingId(null);
    }
  }

  if (loading) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading bookings</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Loading workshop bookings and student details.</p>
        </div>
      </section>
    );
  }

  if (error || !workshop) {
    return (
      <div>
        <Link to="/admin/workshops" className="back-link">
          Back to admin workshops
        </Link>
        <section className="card" role="alert">
          <div className="card-header">
            <h1 className="card-title">Could not load bookings</h1>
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

  return (
    <div className="stack">
      <div>
        <Link to="/admin/workshops" className="back-link">
          Back to admin workshops
        </Link>

        <h1 className="page-title">{workshop.title}</h1>
        <p className="page-lead" style={{ marginBottom: '16px' }}>
          {workshop.venue} — starts {formatIstDateTime(workshop.starts_at)} (
          {workshop.approval_mode} mode)
        </p>

        <div className="card">
          <div className="card-body">
            <SeatProgressBar
              taken={workshop.seats_taken}
              total={workshop.seats_total}
            />
          </div>
        </div>
      </div>

      {actionNotice ? (
        <div
          className={`banner banner-${actionNotice.tone}`}
          role="status"
          style={{ marginBottom: 0 }}
        >
          {actionNotice.message}
        </div>
      ) : null}

      {bookings.length === 0 ? (
        <section className="card">
          <div className="card-body">
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
              No bookings for this workshop yet.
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
                <th>Status</th>
                <th>Booked (IST)</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((booking) => (
                <tr key={booking.id}>
                  <td>
                    <div className="cell-title">{booking.student.name}</div>
                    <div className="cell-sub mono">{booking.student.email}</div>
                  </td>
                  <td className="mono">
                    <div>
                      {booking.student.roll_no || '-'} · Year{' '}
                      {booking.student.year ?? '-'}
                    </div>
                    <div className="cell-sub">
                      {booking.student.department || '-'} ·{' '}
                      {booking.student.phone || '-'}
                    </div>
                  </td>
                  <td>
                    <BookingStatusBadge status={booking.status} />
                  </td>
                  <td className="mono">{formatIstDateTime(booking.created_at)}</td>
                  <td>
                    {confirmRejectId === booking.id ? (
                      <div className="btn-row" role="group" aria-label="Confirm rejection">
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={actingId === booking.id}
                          onClick={() =>
                            handleBookingAction(booking.id, 'reject')
                          }
                        >
                          {actingId === booking.id ? 'Rejecting...' : 'Confirm reject'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={actingId === booking.id}
                          onClick={() => setConfirmRejectId(null)}
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={
                            actingId === booking.id ||
                            !['pending', 'waitlisted'].includes(booking.status)
                          }
                          onClick={() =>
                            handleBookingAction(booking.id, 'approve')
                          }
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={
                            actingId === booking.id ||
                            !['pending', 'waitlisted', 'confirmed'].includes(booking.status)
                          }
                          onClick={() => {
                            setActionNotice(null);
                            setConfirmRejectId(booking.id);
                          }}
                        >
                          Reject
                        </button>
                      </div>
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

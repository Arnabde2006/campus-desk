import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import BookingStatusBadge from '../components/BookingStatusBadge.jsx';
import { formatPassCode } from '../components/QrPass.jsx';
import SeatProgressBar from '../components/SeatProgressBar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  approveAdminBooking,
  listAdminWorkshopBookings,
  markBookingAttended,
  rejectAdminBooking,
} from '../lib/api.js';
import { formatIstDateTime } from '../lib/time.js';
import usePageTitle from '../lib/usePageTitle.js';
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
  const [searchQuery, setSearchQuery] = useState('');

  usePageTitle(
    workshop?.title ? `${workshop.title} Bookings` : 'Workshop Bookings'
  );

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
      } else if (action === 'attend') {
        await markBookingAttended(accessToken, bookingId);
        setActionNotice({
          tone: 'ok',
          message: 'Marked as attended. The seat remains counted.',
        });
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

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return bookings;
    return bookings.filter((booking) => {
      const passCode = formatPassCode(booking.id).toLowerCase();
      const name = (booking.student?.name || '').toLowerCase();
      const email = (booking.student?.email || '').toLowerCase();
      const rollNo = (booking.student?.roll_no || '').toLowerCase();
      return (
        passCode.includes(q) ||
        name.includes(q) ||
        email.includes(q) ||
        rollNo.includes(q)
      );
    });
  }, [bookings, searchQuery]);

  if (loading) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading bookings</h1>
          <span className="status-badge status-pending">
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

        <div className="admin-header-row" style={{ marginBottom: '16px' }}>
          <div>
            <h1 className="page-title">{workshop.title}</h1>
            <p className="page-lead" style={{ marginBottom: 0 }}>
              {workshop.venue} — starts {formatIstDateTime(workshop.starts_at)} (
              {workshop.approval_mode} mode)
            </p>
          </div>
          <Link
            to={`/admin/workshops/${workshop.id}/scan`}
            className="btn btn-primary"
          >
            Scan passes
          </Link>
        </div>

        <div className="card">
          <div className="card-body">
            <div className="summary-row">
              <SeatProgressBar
                taken={workshop.seats_taken}
                total={workshop.seats_total}
              />
              <div className="summary-stats" aria-label="Booking counts">
                <div className="summary-stat">
                  <span className="summary-stat-label">Attended</span>
                  <span className="summary-stat-value">
                    {workshop.attended_count ?? 0}
                  </span>
                </div>
                <div className="summary-stat">
                  <span className="summary-stat-label">Confirmed</span>
                  <span className="summary-stat-value">
                    {workshop.confirmed_count ?? 0}
                  </span>
                </div>
                <div className="summary-stat">
                  <span className="summary-stat-label">Pending</span>
                  <span className="summary-stat-value">
                    {workshop.pending_count ?? 0}
                  </span>
                </div>
                <div className="summary-stat">
                  <span className="summary-stat-label">Waitlisted</span>
                  <span className="summary-stat-value">
                    {workshop.waitlisted_count ?? 0}
                  </span>
                </div>
              </div>
            </div>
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
        <>
          <div className="table-toolbar">
            <div className="table-search">
              <label className="field-label" htmlFor="booking-search" style={{ display: 'block', marginBottom: '4px' }}>
                Search bookings
              </label>
              <input
                id="booking-search"
                type="search"
                className="input"
                placeholder="Pass code, name, email or roll number"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <span className="table-count mono">
              Showing {filteredBookings.length} of {bookings.length}
            </span>
          </div>

          {filteredBookings.length === 0 ? (
            <section className="card">
              <div className="card-body">
                <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
                  No bookings match your search.
                </p>
              </div>
            </section>
          ) : (
            <>
              <div className="responsive-cards">
                {filteredBookings.map((booking) => {
                  const passCode = formatPassCode(booking.id);
                  return (
                    <article key={booking.id} className="card">
                      <div className="card-header">
                        <div>
                          <div className="cell-title">{booking.student.name}</div>
                          <div
                            className="cell-sub mono"
                            style={{ overflowWrap: 'anywhere' }}
                          >
                            {booking.student.email}
                          </div>
                        </div>
                        <BookingStatusBadge status={booking.status} />
                      </div>
                      <div className="card-body">
                        <div
                          className="cell-sub mono"
                          style={{ marginTop: 0, overflowWrap: 'anywhere' }}
                        >
                          <div>
                            Pass:{' '}
                            <Link
                              to={`/admin/checkin/${booking.id}`}
                              className="pass-code-link"
                            >
                              {passCode}
                            </Link>
                          </div>
                          <div>
                            {booking.student.roll_no || '-'} · Year{' '}
                            {booking.student.year ?? '-'}
                          </div>
                          <div>
                            {booking.student.department || '-'} ·{' '}
                            {booking.student.phone || '-'}
                          </div>
                          <div>Booked: {formatIstDateTime(booking.created_at)}</div>
                        </div>
                      </div>
                      <div className="card-footer">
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
                            {booking.status === 'confirmed' ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={actingId === booking.id}
                                onClick={() =>
                                  handleBookingAction(booking.id, 'attend')
                                }
                              >
                                {actingId === booking.id ? 'Marking...' : 'Mark attended'}
                              </button>
                            ) : null}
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
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="table-wrap responsive-table">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Pass</th>
                      <th>Student</th>
                      <th>Details</th>
                      <th>Status</th>
                      <th>Booked (IST)</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBookings.map((booking) => {
                      const passCode = formatPassCode(booking.id);
                      return (
                        <tr key={booking.id}>
                          <td className="mono">
                            <Link
                              to={`/admin/checkin/${booking.id}`}
                              className="pass-code-link"
                            >
                              {passCode}
                            </Link>
                          </td>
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
                                {booking.status === 'confirmed' ? (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-primary"
                                    disabled={actingId === booking.id}
                                    onClick={() =>
                                      handleBookingAction(booking.id, 'attend')
                                    }
                                  >
                                    {actingId === booking.id ? 'Marking...' : 'Mark attended'}
                                  </button>
                                ) : null}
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
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

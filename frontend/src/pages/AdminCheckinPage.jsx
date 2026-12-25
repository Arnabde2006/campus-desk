import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import BookingStatusBadge from '../components/BookingStatusBadge.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  getAdminBookingForCheckin,
  markBookingAttended,
} from '../lib/api.js';
import { formatIstDateTime } from '../lib/time.js';
import '../styles/workshops.css';

function getLoadErrorMessage(err) {
  if (err?.status === 422) {
    return 'This check-in link is not a valid pass code.';
  }
  if (err?.status === 404 || err?.code === 'booking_not_found') {
    return 'Unknown pass. No booking matches this code.';
  }
  return err?.message || 'Could not load pass details.';
}

function getStatusBanner(record) {
  if (record.status === 'attended') {
    return {
      tone: 'ok',
      message: 'Already attended. This pass has already been checked in.',
    };
  }
  if (record.status !== 'confirmed') {
    return {
      tone: 'error',
      message: `Not confirmed. Only confirmed bookings can be checked in (current status: ${record.status}).`,
    };
  }
  if (!record.checkin_window_open) {
    return {
      tone: 'pending',
      message:
        'Outside the check-in window. Check-in is allowed from 24 hours before the workshop starts until 24 hours after.',
    };
  }
  return null;
}

export default function AdminCheckinPage() {
  const { bookingId } = useParams();
  const { accessToken } = useAuth();

  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [marking, setMarking] = useState(false);
  const [actionNotice, setActionNotice] = useState(null);

  const load = useCallback(
    async (signal) => {
      if (!accessToken || !bookingId) return;
      setLoading(true);
      setError(null);
      try {
        const result = await getAdminBookingForCheckin(
          accessToken,
          bookingId,
          signal
        );
        setRecord(result);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setRecord(null);
        setError(getLoadErrorMessage(err));
      } finally {
        if (!signal || !signal.aborted) {
          setLoading(false);
        }
      }
    },
    [accessToken, bookingId]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function handleMarkAttended() {
    if (!record) return;
    setMarking(true);
    setActionNotice(null);
    try {
      await markBookingAttended(accessToken, record.id);
      setActionNotice({
        tone: 'ok',
        message: 'Marked as attended. The seat remains counted.',
      });
      await load();
    } catch (err) {
      setActionNotice({
        tone: 'error',
        message: err?.message || 'Could not mark attendance.',
      });
      await load();
    } finally {
      setMarking(false);
    }
  }

  if (loading) {
    return (
      <section className="card" aria-live="polite">
        <div className="card-header">
          <h1 className="card-title">Loading pass</h1>
          <span className="status-badge status-pending">
            <span className="status-dot" aria-hidden="true" />
            Loading
          </span>
        </div>
        <div className="card-body">
          <p>Checking pass details. Opening this page does not mark attendance.</p>
        </div>
      </section>
    );
  }

  if (error || !record) {
    return (
      <div>
        <Link to="/admin/workshops" className="back-link">
          Back to admin workshops
        </Link>
        <section className="card" role="alert">
          <div className="card-header">
            <h1 className="card-title">Pass unavailable</h1>
            <span className="status-badge status-error">
              <span className="status-dot" aria-hidden="true" />
              Error
            </span>
          </div>
          <div className="card-body">
            <p>{error || 'Unknown pass. No booking matches this code.'}</p>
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

  const statusBanner = getStatusBanner(record);

  return (
    <div className="stack">
      <div>
        <Link
          to={`/admin/workshops/${record.workshop.id}/bookings`}
          className="back-link"
        >
          Back to workshop bookings
        </Link>

        <h1 className="page-title">Attendance check-in</h1>
        <p className="page-lead" style={{ marginBottom: '16px' }}>
          Verify the student and workshop details below before marking attendance.
          Opening this page does not change the booking.
        </p>

        {actionNotice ? (
          <div className={`banner banner-${actionNotice.tone}`} role="status">
            {actionNotice.message}
          </div>
        ) : null}

        {statusBanner && actionNotice?.tone !== 'ok' ? (
          <div className={`banner banner-${statusBanner.tone}`} role="status">
            {statusBanner.message}
          </div>
        ) : null}

        <section className="card">
          <div className="card-header">
            <h2 className="card-title mono">Pass {record.pass_code}</h2>
            <BookingStatusBadge status={record.status} />
          </div>

          <div className="card-body">
            <dl className="kv-grid">
              <div className="kv-row">
                <dt className="kv-label">Student name</dt>
                <dd className="kv-value">{record.student.name}</dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Roll number</dt>
                <dd className="kv-value mono">{record.student.roll_no || '-'}</dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Department</dt>
                <dd className="kv-value">{record.student.department || '-'}</dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Year</dt>
                <dd className="kv-value mono">{record.student.year ?? '-'}</dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Workshop</dt>
                <dd className="kv-value">{record.workshop.title}</dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Venue</dt>
                <dd className="kv-value">{record.workshop.venue}</dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Starts at (IST)</dt>
                <dd className="kv-value mono">
                  {formatIstDateTime(record.workshop.starts_at)}
                </dd>
              </div>
              <div className="kv-row">
                <dt className="kv-label">Status</dt>
                <dd className="kv-value">
                  <BookingStatusBadge status={record.status} />
                </dd>
              </div>
            </dl>
          </div>

          <div className="card-footer">
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!record.can_mark_attended || marking}
                onClick={handleMarkAttended}
              >
                {marking
                  ? 'Marking attended...'
                  : record.status === 'attended'
                    ? 'Already attended'
                    : 'Mark attended'}
              </button>
              <Link
                to={`/admin/workshops/${record.workshop.id}/bookings`}
                className="btn"
              >
                View all bookings
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

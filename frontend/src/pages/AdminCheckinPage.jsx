import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import CheckinDetailsCard from '../components/CheckinDetailsCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  getAdminBookingForCheckin,
  markBookingAttended,
} from '../lib/api.js';
import { getCheckinLoadErrorMessage } from '../lib/checkin.js';
import usePageTitle from '../lib/usePageTitle.js';
import '../styles/workshops.css';

export default function AdminCheckinPage() {
  const { bookingId } = useParams();
  const { accessToken } = useAuth();

  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [marking, setMarking] = useState(false);
  const [actionNotice, setActionNotice] = useState(null);

  usePageTitle(
    record?.workshop?.title
      ? `${record.workshop.title} Check-in`
      : 'Attendance Check-in'
  );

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
        setError(getCheckinLoadErrorMessage(err));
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

        <CheckinDetailsCard
          record={record}
          marking={marking}
          actionNotice={actionNotice}
          onMarkAttended={handleMarkAttended}
        />
      </div>
    </div>
  );
}

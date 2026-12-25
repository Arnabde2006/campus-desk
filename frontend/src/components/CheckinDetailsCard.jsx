import { Link } from 'react-router-dom';
import BookingStatusBadge from './BookingStatusBadge.jsx';
import { getCheckinStatusBanner } from '../lib/checkin.js';
import { formatIstDateTime } from '../lib/time.js';

export default function CheckinDetailsCard({
  record,
  marking = false,
  actionNotice = null,
  onMarkAttended,
  extraActions = null,
  showAllBookingsLink = true,
}) {
  const statusBanner = getCheckinStatusBanner(record);

  return (
    <div>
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
              onClick={onMarkAttended}
            >
              {marking
                ? 'Marking attended...'
                : record.status === 'attended'
                  ? 'Already attended'
                  : 'Mark attended'}
            </button>
            {extraActions}
            {showAllBookingsLink ? (
              <Link
                to={`/admin/workshops/${record.workshop.id}/bookings`}
                className="btn"
              >
                View all bookings
              </Link>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}

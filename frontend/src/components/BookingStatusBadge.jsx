const BOOKING_STATUS_MAP = {
  confirmed: { label: 'Confirmed', tone: 'ok' },
  attended: { label: 'Attended', tone: 'ok' },
  pending: { label: 'Pending', tone: 'pending' },
  waitlisted: { label: 'Waitlisted', tone: 'pending' },
  rejected: { label: 'Rejected', tone: 'error' },
  cancelled: { label: 'Cancelled', tone: 'error' },
};

export default function BookingStatusBadge({ status }) {
  const meta = BOOKING_STATUS_MAP[status] || { label: status || 'Unknown', tone: 'pending' };
  return (
    <span className={`status-badge status-${meta.tone}`}>
      <span className="status-dot" aria-hidden="true" />
      {meta.label}
    </span>
  );
}

const BOOKING_STATUS_MAP = {
  confirmed: {
    label: 'Confirmed',
    tone: 'ok',
    headline: 'You have a seat',
    nextStep:
      "We'll see you at the venue. Cancel before the start time if your plans change.",
  },
  attended: {
    label: 'Attended',
    tone: 'ok',
    headline: 'You attended this workshop',
    nextStep: 'No further action is needed.',
  },
  pending: {
    label: 'Pending',
    tone: 'pending',
    headline: 'Waiting for approval',
    nextStep: 'An admin will review your request and update your status here.',
  },
  waitlisted: {
    label: 'Waitlisted',
    tone: 'pending',
    headline: "You're on the waitlist",
    nextStep:
      'If a seat opens before the workshop starts, the oldest waitlisted student is confirmed automatically.',
  },
  rejected: {
    label: 'Rejected',
    tone: 'error',
    headline: 'Request not approved',
    nextStep: 'You can request again while booking is open.',
  },
  cancelled: {
    label: 'Cancelled',
    tone: 'error',
    headline: 'Booking cancelled',
    nextStep: 'You can book again while booking is open.',
  },
};

export function getBookingStatusInfo(status) {
  return (
    BOOKING_STATUS_MAP[status] || {
      label: status || 'Unknown',
      tone: 'pending',
      headline: status || 'Booking status updated',
      nextStep: 'Check back later for updates.',
    }
  );
}

export default function BookingStatusBadge({ status }) {
  const meta = getBookingStatusInfo(status);
  return (
    <span className={`status-badge status-${meta.tone}`}>
      <span className="status-dot" aria-hidden="true" />
      {meta.label}
    </span>
  );
}

const CHECKIN_PATH_RE =
  /^\/admin\/checkin\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function parseCheckinBookingId(rawValue, expectedOrigin) {
  if (typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.origin !== expectedOrigin) return null;
  if (parsed.search || parsed.hash) return null;

  const match = CHECKIN_PATH_RE.exec(parsed.pathname);
  return match ? match[1] : null;
}

export function getCheckinLoadErrorMessage(err) {
  if (err?.status === 422) {
    return 'This check-in link is not a valid pass code.';
  }
  if (err?.status === 404 || err?.code === 'booking_not_found') {
    return 'Unknown pass. No booking matches this code.';
  }
  return err?.message || 'Could not load pass details.';
}

export function getCheckinStatusBanner(record) {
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

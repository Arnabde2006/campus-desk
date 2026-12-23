import { istInputToIso } from './time.js';

const ROLL_NO_RE = /^[A-Z0-9/_-]+$/;
const PHONE_ALLOWED_RE = /^\+?[0-9\s-]+$/;

export function normalizePhone(raw) {
  const trimmed = String(raw || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

export function validateProfileForm(values) {
  const errors = {};
  const cleaned = {};

  const name = String(values.name || '').trim();
  if (name.length < 2 || name.length > 100) {
    errors.name = 'Name must be between 2 and 100 characters.';
  } else {
    cleaned.name = name;
  }

  const rollNo = String(values.roll_no || '').trim().toUpperCase();
  if (rollNo.length < 3 || rollNo.length > 32 || !ROLL_NO_RE.test(rollNo)) {
    errors.roll_no =
      'Roll number must be 3 to 32 characters (letters, numbers, /, _, or -).';
  } else {
    cleaned.roll_no = rollNo;
  }

  const department = String(values.department || '').trim();
  if (department.length < 2 || department.length > 80) {
    errors.department = 'Department must be between 2 and 80 characters.';
  } else {
    cleaned.department = department;
  }

  const rawYear = String(values.year ?? '').trim();
  const yearNum = Number(rawYear);
  if (
    !rawYear ||
    !/^\d+$/.test(rawYear) ||
    !Number.isInteger(yearNum) ||
    yearNum < 1 ||
    yearNum > 6
  ) {
    errors.year = 'Year must be a whole number between 1 and 6.';
  } else {
    cleaned.year = yearNum;
  }

  const rawPhone = String(values.phone || '').trim();
  const digits = rawPhone.replace(/\D/g, '');
  if (!rawPhone || !PHONE_ALLOWED_RE.test(rawPhone) || digits.length < 10 || digits.length > 15) {
    errors.phone = 'Enter a valid phone number (10 to 15 digits).';
  } else {
    cleaned.phone = normalizePhone(rawPhone);
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: cleaned,
  };
}

export function validateWorkshopForm(values, { minSeats = 1, approvalLocked = false, currentApprovalMode = null } = {}) {
  const errors = {};
  const cleaned = {};

  const title = String(values.title || '').trim();
  if (title.length < 2 || title.length > 120) {
    errors.title = 'Title must be between 2 and 120 characters.';
  } else {
    cleaned.title = title;
  }

  const description = String(values.description || '').trim();
  if (description.length > 2000) {
    errors.description = 'Description cannot exceed 2000 characters.';
  } else {
    cleaned.description = description;
  }

  const venue = String(values.venue || '').trim();
  if (venue.length < 2 || venue.length > 120) {
    errors.venue = 'Venue must be between 2 and 120 characters.';
  } else {
    cleaned.venue = venue;
  }

  const startsAtIso = istInputToIso(values.starts_at);
  if (!startsAtIso) {
    errors.starts_at = 'Enter a valid start date and time (IST).';
  } else {
    cleaned.starts_at = startsAtIso;
  }

  const closesAtIso = istInputToIso(values.booking_closes_at);
  if (!closesAtIso) {
    errors.booking_closes_at = 'Enter a valid booking close date and time (IST).';
  } else {
    cleaned.booking_closes_at = closesAtIso;
  }

  if (startsAtIso && closesAtIso && new Date(closesAtIso) > new Date(startsAtIso)) {
    errors.booking_closes_at =
      'Booking close time must be on or before the start time.';
  }

  const rawSeats = String(values.seats_total ?? '').trim();
  const seatsNum = Number(rawSeats);
  if (!rawSeats || !/^\d+$/.test(rawSeats) || !Number.isInteger(seatsNum) || seatsNum < 1) {
    errors.seats_total = 'Total seats must be a whole number greater than 0.';
  } else if (seatsNum < minSeats) {
    errors.seats_total = `Total seats cannot be less than seats already taken (${minSeats}).`;
  } else {
    cleaned.seats_total = seatsNum;
  }

  const mode = String(values.approval_mode || '');
  if (mode !== 'auto' && mode !== 'manual') {
    errors.approval_mode = 'Select auto or manual approval.';
  } else if (approvalLocked && currentApprovalMode && mode !== currentApprovalMode) {
    errors.approval_mode =
      'Approval mode cannot be changed after bookings exist for this workshop.';
  } else {
    cleaned.approval_mode = mode;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: cleaned,
  };
}

export const MAX_SUBMISSION_BYTES = 2 * 1024 * 1024;
export const ALLOWED_SUBMISSION_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
];

export function validateEventForm(values, { datesLocked = false } = {}) {
  const errors = {};
  const cleaned = {};

  const title = String(values.title || '').trim();
  if (title.length < 2 || title.length > 120) {
    errors.title = 'Title must be between 2 and 120 characters.';
  } else {
    cleaned.title = title;
  }

  const rules = String(values.rules || '').trim();
  if (rules.length > 4000) {
    errors.rules = 'Rules cannot exceed 4000 characters.';
  } else {
    cleaned.rules = rules;
  }

  if (!datesLocked) {
    const openIso = istInputToIso(values.submissions_open_at);
    if (!openIso) {
      errors.submissions_open_at = 'Enter a valid open date and time (IST).';
    } else {
      cleaned.submissions_open_at = openIso;
    }

    const closeIso = istInputToIso(values.submissions_close_at);
    if (!closeIso) {
      errors.submissions_close_at = 'Enter a valid close date and time (IST).';
    } else {
      cleaned.submissions_close_at = closeIso;
    }

    if (openIso && closeIso && new Date(openIso) >= new Date(closeIso)) {
      errors.submissions_close_at = 'Close time must be after the open time.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: cleaned,
  };
}

export function validateSubmissionFile(file) {
  if (!file) {
    return 'Choose a file to upload.';
  }
  if (!ALLOWED_SUBMISSION_TYPES.includes(file.type)) {
    return 'Only PDF, PNG, JPG, and WebP files are allowed.';
  }
  if (file.size <= 0) {
    return 'The selected file is empty.';
  }
  if (file.size > MAX_SUBMISSION_BYTES) {
    return 'File size must be 2 MB or less.';
  }
  return null;
}

export function validateScoreInput(rawValue) {
  const trimmed = String(rawValue ?? '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Enter a score between 0 and 10.' };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0 || num > 10) {
    return { valid: false, error: 'Score must be between 0 and 10.' };
  }
  return { valid: true, value: Math.round(num * 100) / 100, error: null };
}

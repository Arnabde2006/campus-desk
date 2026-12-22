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

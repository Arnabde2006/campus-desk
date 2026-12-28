const IST_TIME_ZONE = 'Asia/Kolkata';

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const datePartsFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const inputPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function partsMap(formatter, date) {
  const out = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      out[part.type] = part.value;
    }
  }
  return out;
}

const dateOnlyFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST_TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

export function formatDateOnly(isoDate) {
  const trimmed = String(isoDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return '-';
  const parsed = new Date(`${trimmed}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return '-';
  return dateOnlyFormatter.format(parsed);
}

export function formatIstDateTime(isoString) {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  return `${dateTimeFormatter.format(date)} IST`;
}

export function formatIstDateParts(isoString) {
  if (!isoString) return { day: '-', month: '', time: '-' };
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return { day: '-', month: '', time: '-' };
  const parts = partsMap(datePartsFormatter, date);
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    day: parts.day,
    month: parts.month,
    time: `${hour}:${parts.minute} IST`,
  };
}

export function isoToIstInput(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const parts = partsMap(inputPartsFormatter, date);
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}`;
}

export function istInputToIso(inputValue) {
  const trimmed = String(inputValue || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return null;
  }
  const parsed = new Date(`${trimmed}:00+05:30`);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

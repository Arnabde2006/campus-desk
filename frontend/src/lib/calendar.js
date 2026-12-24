function escapeIcsText(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsUtc(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

function toSafeFilename(title) {
  const slug = String(title || 'workshop')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'workshop'}.ics`;
}

export function buildWorkshopIcs(workshop) {
  const start = new Date(workshop.starts_at);
  if (Number.isNaN(start.getTime())) {
    throw new Error('Workshop start time is invalid.');
  }

  // Workshops do not store an end time; default to 1 hour and note it clearly.
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const now = new Date();

  const descParts = [];
  if (workshop.description && String(workshop.description).trim()) {
    descParts.push(String(workshop.description).trim());
  }
  descParts.push('Note: The end time is an estimate (1 hour from start).');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Campus Desk//Workshops//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:workshop-${workshop.id}@campus-desk`,
    `DTSTAMP:${formatIcsUtc(now)}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(workshop.title)}`,
    `LOCATION:${escapeIcsText(workshop.venue)}`,
    `DESCRIPTION:${escapeIcsText(descParts.join('\n\n'))}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}

export function downloadWorkshopIcs(workshop) {
  const icsContent = buildWorkshopIcs(workshop);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = toSafeFilename(workshop.title);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

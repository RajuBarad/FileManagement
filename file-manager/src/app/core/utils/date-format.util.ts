/**
 * Parses Date objects, SQL Server strings ('YYYY-MM-DD HH:mm:ss'), and ISO dates safely.
 */
export function parseSafeDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  const trimmed = String(value).trim();
  if (!trimmed) return null;

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 0, 0, 0, 0);
  }

  const sqlNormalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)
    ? trimmed.replace(' ', 'T')
    : trimmed;

  const parsed = new Date(sqlNormalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Formats a Date or date string in YYYY-MM-DD format using local calendar components (avoids UTC day shifts).
 */
export function formatDateYyyyMmDd(value: Date | string | null | undefined): string {
  const d = parseSafeDate(value);
  if (!d) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Formats a Date or date string in dd/MM/yyyy format.
 */
export function formatDateDdMmYyyy(value: Date | string | null | undefined): string {
  const d = parseSafeDate(value);
  if (!d) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Formats a Date or datetime string in dd/MM/yyyy, hh:mm AM/PM format.
 */
export function formatDateTimeDdMmYyyy(value: Date | string | null | undefined): string {
  const d = parseSafeDate(value);
  if (!d) return '';
  const datePart = formatDateDdMmYyyy(d);
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${datePart}, ${hours}:${minutes} ${ampm}`;
}

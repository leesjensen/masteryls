// Date helpers for the schedule editor's native date pickers. Schedule markdown stores display
// dates ("Tue Jan 13 2027"); <input type="date"> needs "YYYY-MM-DD".

export function pickerValueFromTextDate(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return '';
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return raw;
  }

  // Support schedule formats like "Tue Jan 13", "Jan 13", "Tue Jan 13 2027", "Jan 13 2027".
  const partsMatch = raw.match(/^(?:[A-Za-z]{3}\s+)?([A-Za-z]{3,9})\s+(\d{1,2})(?:\s+(\d{4}))?$/);
  if (partsMatch) {
    const monthText = partsMatch[1].slice(0, 3).toLowerCase();
    const day = Number(partsMatch[2]);
    const parsedYear = partsMatch[3] ? Number(partsMatch[3]) : NaN;
    const monthMap = {
      jan: 1,
      feb: 2,
      mar: 3,
      apr: 4,
      may: 5,
      jun: 6,
      jul: 7,
      aug: 8,
      sep: 9,
      oct: 10,
      nov: 11,
      dec: 12,
    };

    const month = monthMap[monthText];
    if (month && day >= 1 && day <= 31) {
      const year = Number.isFinite(parsedYear) ? parsedYear : new Date().getFullYear();
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return `${year}-${mm}-${dd}`;
    }
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  return parsed.toISOString().slice(0, 10);
}

/**
 * Whether a native date picker value is ready to save. While the learner types a year, Chrome
 * reports each keystroke as a full date with a partial year ("0002-…", "0020-…", "0202-…").
 * Saving those round-tripped them through the display format, which read "2"/"20" back as
 * 2002/2020 and overwrote the input mid-typing — so typing 2027 ended up as 2007 (a real bug).
 * Only an empty value (cleared) or a date with a four-digit year from 1000 on is committed.
 */
export function isCommittablePickerValue(value) {
  const raw = String(value || '').trim();
  if (!raw) return true;
  const match = raw.match(/^(\d{4})-\d{2}-\d{2}$/);
  return Boolean(match) && Number(match[1]) >= 1000;
}

export function textDateFromPickerValue(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return '';
  }

  const parsed = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }

  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
    .format(parsed)
    .replace(',', '');
}

function localIsoDate(date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * The date an empty picker should start on: the nearest earlier entry that has a date
 * (the previous session / special day), else today. Returns a "YYYY-MM-DD" picker value.
 */
export function defaultPickerDate(previousTextDates = [], today = new Date()) {
  for (let i = previousTextDates.length - 1; i >= 0; i -= 1) {
    const value = pickerValueFromTextDate(previousTextDates[i]);
    if (value) {
      return value;
    }
  }
  return localIsoDate(today);
}

/**
 * Clock-time conversion for the call sheet editors.
 *
 * Time-of-day columns on call sheets (callTime, wrapTime, sunrise, sunset,
 * hmuTime, wardrobeTime, onSetTime) are free-form strings, and the rows in a
 * live workspace hold two different shapes: a 24-hour "07:00" written by an
 * <input type="time">, and a printable clock label "7:00 AM" written by the
 * example seed and by the sun-time resolver.
 *
 * An <input type="time"> renders NOTHING for a value it cannot parse as
 * 24-hour "HH:mm". It logs `The specified value "7:00 AM" does not conform to
 * the required format` and shows an empty --:-- --. So a stored label reads as
 * "no call time" to the producer editing the sheet while the crew's printed
 * copy carries 7:00 AM. Every editor bound to one of these columns has to
 * convert on the way into the input.
 *
 * Which shape to STORE is decided by the print layer, and it differs per
 * column:
 *
 * - callTime, wrapTime and the talent times print through formatTime() in
 *   lib/printable-helpers, which turns "07:00" into "7:00 AM". These columns
 *   are also sorted in the database (`orderBy: { callTime: "asc" }`, 9 call
 *   sites) as raw strings, and only the 24-hour shape sorts chronologically:
 *   clock labels sort a 6:30 PM crew member ABOVE the 7:00 AM call. Store
 *   toTimeInputValue(), the input's own output.
 * - sunrise and sunset print VERBATIM (lib/call-sheet-print renders the column
 *   with no formatter) and are never sorted. Store toClockLabel().
 *
 * Both directions are needed because both shapes already exist in stored rows.
 */

/**
 * Any stored shape to the 24-hour "HH:mm" an <input type="time"> accepts.
 * Returns "" for anything unparseable, which blanks the input rather than
 * letting the browser reject the value.
 *
 * Accepts "7:00", "07:00", "07:00:30", "7:00 AM", "7:00am", "7:00 P.M.".
 */
export function toTimeInputValue(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (match24) {
    const h = Number(match24[1]);
    const m = Number(match24[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return "";
    return `${String(h).padStart(2, "0")}:${match24[2]}`;
  }

  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})\s*([AaPp])\.?[Mm]\.?$/);
  if (!match12) return "";
  let h = Number(match12[1]);
  const m = Number(match12[2]);
  if (m > 59) return "";
  const isPM = match12[3].toLowerCase() === "p";
  // Hours outside 1-12 are not real 12-hour notation, but stored rows carry
  // them ("0:30 AM", "13:00 AM"). Reading the hour anyway shows the producer a
  // time instead of an empty field, which is the failure this module exists to
  // stop. An hour that overflows past 23 has no reading and blanks.
  if (h === 12) h = isPM ? 12 : 0;
  else if (isPM) h += 12;
  if (h > 23) return "";
  return `${String(h).padStart(2, "0")}:${match12[2]}`;
}

/**
 * Any stored shape to the printable clock label "7:00 AM", the form the
 * crew sheet renders verbatim for sunrise and sunset. Returns "" for anything
 * unparseable so a bad value never reaches the printed page as garbage.
 */
export function toClockLabel(raw: string | null | undefined): string {
  const value = toTimeInputValue(raw);
  if (!value) return "";
  const [hStr, m] = value.split(":");
  const h = Number(hStr);
  return `${h % 12 || 12}:${m} ${h >= 12 ? "PM" : "AM"}`;
}

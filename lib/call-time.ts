/**
 * Turn a call sheet's free-form call time into a real moment on its shoot day.
 *
 * `CallSheet.callTime` is a string a producer types, so this accepts the two
 * forms the call sheet editor produces, `18:00` and `6:00 PM`, and returns null
 * for anything else. Bare `6am` and `6 PM` are not accepted: minutes are
 * required.
 *
 * This lived as three copies, one of which carried a comment claiming `6am`
 * parsed. Meal penalty and turnaround both compare a wrap time against this,
 * so a drift between copies would put two badges on the same DPR page in
 * disagreement about when tomorrow starts.
 */
export function parseCallTimeOnDate(shootDate: Date, callTime: string): Date | null {
  const trimmed = callTime.trim();
  const date = new Date(shootDate);
  date.setHours(0, 0, 0, 0);

  const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
  if (ampmMatch) {
    let hours = parseInt(ampmMatch[1], 10);
    const minutes = parseInt(ampmMatch[2], 10);
    const isPm = ampmMatch[3].toLowerCase() === "pm";
    if (isPm && hours < 12) hours += 12;
    if (!isPm && hours === 12) hours = 0;
    date.setHours(hours, minutes, 0, 0);
    return date;
  }

  const hourMinuteMatch = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (hourMinuteMatch) {
    const hours = parseInt(hourMinuteMatch[1], 10);
    const minutes = parseInt(hourMinuteMatch[2], 10);
    date.setHours(hours, minutes, 0, 0);
    return date;
  }

  return null;
}

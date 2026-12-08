/** The donor's day query keeps a producer on the same shoot day after editing
 * a schedule block. Only days already loaded for this project can be opened.
 */
export function selectedScheduleDayId(
  search: string,
  scheduleDays: readonly { id: string }[],
): string | null {
  const params = new URLSearchParams(search);
  const requested = params.get("day") ?? params.get("scheduleDay");
  return requested && scheduleDays.some((day) => day.id === requested) ? requested : null;
}

export function projectScheduleHref(projectId: string, dayId: string | null, search = ""): string {
  const params = new URLSearchParams(search);
  params.set("tab", "schedule");
  params.delete("edit");
  params.delete("scheduleDay");
  if (dayId) params.set("day", dayId);
  else params.delete("day");
  return `/app/production/projects/${encodeURIComponent(projectId)}?${params.toString()}`;
}

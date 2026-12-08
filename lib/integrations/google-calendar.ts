const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const DEFAULT_DAY_LENGTH_HOURS = 12;

export interface ScheduleDayCalendarSource {
  id: string;
  date: Date;
  startTime: string;
  wrapTime: string | null;
  locationName: string | null;
  locationAddress: string | null;
  notes: string | null;
  label: string | null;
  projectName: string;
}

export interface CalendarEventInput {
  summary: string;
  location?: string;
  description?: string;
  startTime: string;
  endTime: string;
  timeZone: string;
}

export interface GoogleCalendarEvent {
  id: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
}

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function dateOnly(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate(),
  )}`;
}

function parseTime(value: string): { hour: number; minute: number } | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function localIso(
  date: Date,
  time: { hour: number; minute: number },
): string {
  return `${dateOnly(date)}T${pad(time.hour)}:${pad(time.minute)}:00`;
}

export function buildCalendarEventInput(
  day: ScheduleDayCalendarSource,
  timeZone: string,
): CalendarEventInput | null {
  const start = parseTime(day.startTime);
  if (!start) return null;
  const explicitEnd = day.wrapTime ? parseTime(day.wrapTime) : null;
  const end = explicitEnd ?? {
    hour: (start.hour + DEFAULT_DAY_LENGTH_HOURS) % 24,
    minute: start.minute,
  };
  const crossesMidnight =
    end.hour < start.hour ||
    (end.hour === start.hour && end.minute <= start.minute);
  const endDate = crossesMidnight
    ? new Date(day.date.getTime() + 24 * 60 * 60 * 1000)
    : day.date;
  const description = [
    `Project: ${day.projectName}`,
    `Call: ${day.startTime}`,
    ...(day.wrapTime ? [`Wrap: ${day.wrapTime}`] : []),
    ...(day.notes ? ["", day.notes] : []),
    "",
    "Mirrored from Production Engine.",
  ].join("\n");
  return {
    summary: day.label
      ? `${day.projectName} - ${day.label}`
      : `${day.projectName} - Shoot Day`,
    location:
      day.locationAddress?.trim() || day.locationName?.trim() || undefined,
    description,
    startTime: localIso(day.date, start),
    endTime: localIso(endDate, end),
    timeZone,
  };
}

function eventBody(input: CalendarEventInput) {
  return {
    summary: input.summary,
    location: input.location,
    description: input.description,
    start: { dateTime: input.startTime, timeZone: input.timeZone },
    end: { dateTime: input.endTime, timeZone: input.timeZone },
  };
}

async function calendarRequest(
  accessToken: string,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<unknown> {
  const response = await fetch(`${CALENDAR_API}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  // Deleting an event the owner already removed by hand is a success.
  if (
    init?.method === "DELETE" &&
    (response.status === 404 || response.status === 410)
  ) {
    return null;
  }
  if (!response.ok) {
    const message = (body as { error?: { message?: string } } | null)?.error
      ?.message;
    throw new Error(message ?? "Google Calendar could not be updated");
  }
  return body;
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  input: CalendarEventInput,
): Promise<GoogleCalendarEvent> {
  return (await calendarRequest(
    accessToken,
    "/calendars/primary/events",
    { method: "POST", body: eventBody(input) },
  )) as GoogleCalendarEvent;
}

export async function updateGoogleCalendarEvent(
  accessToken: string,
  eventId: string,
  input: CalendarEventInput,
): Promise<GoogleCalendarEvent> {
  return (await calendarRequest(
    accessToken,
    `/calendars/primary/events/${encodeURIComponent(eventId)}`,
    { method: "PATCH", body: eventBody(input) },
  )) as GoogleCalendarEvent;
}

export async function deleteGoogleCalendarEvent(
  accessToken: string,
  eventId: string,
): Promise<void> {
  await calendarRequest(
    accessToken,
    `/calendars/primary/events/${encodeURIComponent(eventId)}`,
    { method: "DELETE" },
  );
}

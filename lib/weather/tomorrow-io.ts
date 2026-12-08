/**
 * Tomorrow.io 3-period forecast fetcher for the call sheet weather block.
 *
 * Wraps the /v4/weather/forecast endpoint and reduces an hourly forecast
 * for a given shoot date down to three readings (morning ~8am, midday ~1pm,
 * evening ~6pm) keyed in the call sheet's local time zone.
 *
 * Falls back gracefully:
 *  - missing TOMORROW_IO_API_KEY → { ok: false, reason: "no_key" }
 *  - missing location address     → { ok: false, reason: "no_location" }
 *  - API error / bad geocode      → { ok: false, reason: "api_error", message }
 *  - shoot date outside forecast window (>5 days out) → { ok: false, reason: "out_of_range" }
 */

export interface WeatherPeriod {
  summary: string;
  temp: string;
}

export interface ThreePeriodForecast {
  morning: WeatherPeriod;
  midday: WeatherPeriod;
  evening: WeatherPeriod;
}

export type FetchResult =
  | { ok: true; forecast: ThreePeriodForecast }
  | { ok: false; reason: "no_key" | "no_location" | "out_of_range" | "api_error"; message?: string };

/** Map Tomorrow.io weatherCode → human-readable summary. */
const WEATHER_CODE_LABELS: Record<number, string> = {
  0: "Unknown",
  1000: "Clear",
  1100: "Mostly Clear",
  1101: "Partly Cloudy",
  1102: "Mostly Cloudy",
  1001: "Cloudy",
  2000: "Fog",
  2100: "Light Fog",
  4000: "Drizzle",
  4001: "Rain",
  4200: "Light Rain",
  4201: "Heavy Rain",
  5000: "Snow",
  5001: "Flurries",
  5100: "Light Snow",
  5101: "Heavy Snow",
  6000: "Freezing Drizzle",
  6001: "Freezing Rain",
  6200: "Light Freezing Rain",
  6201: "Heavy Freezing Rain",
  7000: "Ice Pellets",
  7101: "Heavy Ice Pellets",
  7102: "Light Ice Pellets",
  8000: "Thunderstorm",
};

function labelForCode(code: number | null | undefined): string {
  if (code == null) return "Unknown";
  return WEATHER_CODE_LABELS[code] ?? "Unknown";
}

function celsiusToFahrenheit(c: number): number {
  return Math.round((c * 9) / 5 + 32);
}

interface ForecastInputs {
  /** ISO YYYY-MM-DD or full ISO timestamp for the shoot date. */
  shootDate: string;
  /** Address string, passed straight to Tomorrow.io's geocoder. */
  locationAddress: string;
  /** Workspace wall-clock zone. Invalid or absent values fall back to UTC. */
  ianaTimezone?: string | null;
}

function localDateHour(iso: string, requestedTimeZone: string | null | undefined) {
  const options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  };
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      ...options,
      timeZone: requestedTimeZone?.trim() || "UTC",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-CA", { ...options, timeZone: "UTC" });
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(iso)).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
  };
}

export async function fetchThreePeriodForecast(input: ForecastInputs): Promise<FetchResult> {
  const apiKey = process.env.TOMORROW_IO_API_KEY?.trim();
  if (!apiKey) return { ok: false, reason: "no_key" };
  if (!input.locationAddress?.trim()) return { ok: false, reason: "no_location" };

  const targetDate = input.shootDate.slice(0, 10);
  const url = new URL("https://api.tomorrow.io/v4/weather/forecast");
  url.searchParams.set("location", input.locationAddress.trim());
  url.searchParams.set("timesteps", "1h");
  url.searchParams.set("units", "imperial");
  url.searchParams.set("apikey", apiKey);

  let res: Response;
  try {
    res = await fetch(url.toString(), { method: "GET" });
  } catch (err) {
    return { ok: false, reason: "api_error", message: err instanceof Error ? err.message : "network" };
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    return { ok: false, reason: "api_error", message: `Tomorrow.io ${res.status}: ${body.slice(0, 200)}` };
  }

  const json = (await res.json()) as {
    timelines?: { hourly?: Array<{ time: string; values: { weatherCode?: number; temperature?: number } }> };
  };
  const hourly = json?.timelines?.hourly ?? [];
  if (hourly.length === 0) return { ok: false, reason: "api_error", message: "No hourly data" };

  const dayHours = hourly
    .map((hour) => ({ hour, local: localDateHour(hour.time, input.ianaTimezone) }))
    .filter(({ local }) => local.date === targetDate);
  if (dayHours.length === 0) return { ok: false, reason: "out_of_range" };

  function pick(targetLocalHour: number): WeatherPeriod {
    let best = dayHours[0];
    let bestDiff = Math.abs(best.local.hour - targetLocalHour);
    for (const h of dayHours) {
      const diff = Math.abs(h.local.hour - targetLocalHour);
      if (diff < bestDiff) {
        best = h;
        bestDiff = diff;
      }
    }
    const code = best.hour.values.weatherCode;
    const tempF = best.hour.values.temperature; // imperial units = F already
    const temp = tempF != null ? `${Math.round(tempF)}°F` : "";
    // Tomorrow.io with units=imperial returns F directly; the helper below
    // is intentionally kept exported in case callers ever switch to metric.
    void celsiusToFahrenheit;
    return { summary: labelForCode(code), temp };
  }

  return {
    ok: true,
    forecast: {
      morning: pick(8),
      midday: pick(13),
      evening: pick(18),
    },
  };
}

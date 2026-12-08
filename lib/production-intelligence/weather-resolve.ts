/**
 * Auto-populate CallSheet weather + sunrise/sunset fields from a free
 * forecast API (Open-Meteo: no API key, no rate limit at our volume).
 *
 * Null-fill only, never overwrites. Same doctrine as
 * propagateHospitalToCallSheets:
 *   - Only fills fields that are currently null/empty.
 *   - Skips silently when prerequisites aren't met (no location,
 *     shoot date outside forecast window, geocoding/fetch failure).
 *   - No external comms, no money, L3 internal write.
 *
 * Forecast window cap is 14 days. Open-Meteo's free tier returns up
 * to 16-day forecasts but accuracy degrades sharply past 14d; better
 * to leave the field null than write a low-confidence prediction.
 *
 * Producer-visible result: weather appears in CallSheet they're
 * about to print/email, without anyone touching the form.
 *
 * resolveCallSheetSunTimes is the per-sheet entry point used by
 * POST /api/production/callsheets/[id]/weather and .../weather/sun.
 * Sunrise and sunset tell a crew when the light goes, so they are the
 * one part of this module that must work on a workspace with no paid
 * weather key. Open-Meteo needs none, unlike the Tomorrow.io provider
 * the rest of the weather block uses.
 */
import { prisma } from "@/lib/prisma";
import { logError, logWarn } from "@/lib/logger";

const FORECAST_WINDOW_DAYS = 14;
const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const HTTP_TIMEOUT_MS = 5000;

// WMO weather-interpretation code descriptions per Open-Meteo docs.
// https://open-meteo.com/en/docs#weather_code-table
const WMO_DESCRIPTIONS: Record<number, string> = {
  0: "Clear",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Freezing fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  56: "Freezing drizzle",
  57: "Freezing drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Rain showers",
  81: "Rain showers",
  82: "Heavy rain showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Thunderstorm with hail",
};

export interface WeatherFillResult {
  projectId: string;
  callSheetsScanned: number;
  callSheetsFilled: number;
  totalFieldsFilled: number;
  skipped: {
    notInForecastWindow: number;
    noLocation: number;
    geocodeFailed: number;
    fetchFailed: number;
    alreadyFilled: number;
  };
}

/**
 * Why a call sheet got no forecast. Every one of these is a real,
 * reportable state a producer can act on, which is the point: a sun
 * time that stays blank on a safety document has to say why.
 */
export type WeatherSkipReason =
  | "not_in_forecast_window"
  | "no_location"
  | "geocode_failed"
  | "fetch_failed";

interface Coordinates {
  lat: number;
  lng: number;
}

interface DailyForecast {
  tempMax: number;
  tempMin: number;
  weatherDescription: string;
  precipProbMax: number;
  sunrise: string;
  sunset: string;
}

function isStringEmpty(value: string | null | undefined): boolean {
  return value === null || value === undefined || value.trim() === "";
}

function isInForecastWindow(shootDate: Date, now: Date): boolean {
  const msInDay = 86_400_000;
  const days = (shootDate.getTime() - now.getTime()) / msInDay;
  return days >= -0.5 && days <= FORECAST_WINDOW_DAYS;
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatTimeOfDay(iso: string): string {
  const t = iso.slice(11, 16);
  const [hStr, mStr] = t.split(":");
  const h = Number(hStr);
  if (!Number.isFinite(h) || !mStr) return iso;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${mStr} ${period}`;
}

function parseGpsString(raw: string): Coordinates | null {
  const [latStr, lngStr] = raw.split(/[,\s]+/).map((s) => s.trim());
  const lat = Number(latStr);
  const lng = Number(lngStr);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

interface LocationInput {
  locationAddress: string | null;
  location: {
    gps: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    zip: string | null;
    name: string | null;
  } | null;
}

function extractCityCandidate(freeTextAddress: string): string | null {
  // "100 Real St, Fort Worth, TX, 76104" -> "Fort Worth"
  // "Fort Worth, TX" -> "Fort Worth"
  // "Fort Worth" -> "Fort Worth"
  // Open-Meteo's geocoder is a place-name search, not an address parser.
  // Strip the trailing state/zip noise and pick the part that looks
  // most like a city: the LAST chunk that is purely alphabetic / spaces.
  const parts = freeTextAddress
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];

  // Scan right-to-left, skipping pure-digit zip codes and 2-letter state
  // codes, looking for the first city-shaped token (has letters AND a
  // space OR is at least 4 chars long).
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (/^\d+$/.test(p)) continue; // pure digits (zip)
    if (/^[A-Z]{2}$/i.test(p)) continue; // 2-letter state abbreviation
    if (p.length >= 4 || /\s/.test(p)) return p;
  }
  return parts[0];
}

function pickLocationQuery(
  cs: LocationInput,
): { gps?: Coordinates; query?: string } {
  // Prefer pre-resolved GPS on the linked Location row, since geocoding
  // is the lossy step.
  const gpsRaw = cs.location?.gps?.trim();
  if (gpsRaw) {
    const parsed = parseGpsString(gpsRaw);
    if (parsed) return { gps: parsed };
  }

  // Open-Meteo's geocoder is a place-name lookup, not a full-address
  // geocoder. Pass ONE token: prefer city, then place name, then a
  // city-shaped chunk extracted from the free-text address.
  const loc = cs.location;
  if (loc) {
    if (loc.city && loc.city.trim()) return { query: loc.city.trim() };
    if (loc.name && loc.name.trim()) return { query: loc.name.trim() };
    if (loc.address && loc.address.trim()) {
      const city = extractCityCandidate(loc.address);
      if (city) return { query: city };
    }
  }

  const raw = cs.locationAddress?.trim();
  if (raw) {
    const city = extractCityCandidate(raw);
    if (city) return { query: city };
  }
  return {};
}

async function geocodeAddress(query: string): Promise<Coordinates | null> {
  if (query.length < 3) return null;
  try {
    const url = `${GEOCODE_URL}?${new URLSearchParams({
      name: query,
      count: "1",
      language: "en",
      format: "json",
    })}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{ latitude: number; longitude: number }>;
    };
    if (!data.results || data.results.length === 0) return null;
    const r = data.results[0];
    if (!Number.isFinite(r.latitude) || !Number.isFinite(r.longitude)) {
      return null;
    }
    return { lat: r.latitude, lng: r.longitude };
  } catch (e) {
    logWarn(
      { route: "weather-resolve:geocode" },
      e instanceof Error ? e.message : String(e),
    );
    return null;
  }
}

async function fetchForecast(
  coords: Coordinates,
  shootDateIso: string,
): Promise<DailyForecast | null> {
  try {
    const params = new URLSearchParams({
      latitude: String(coords.lat),
      longitude: String(coords.lng),
      daily:
        "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,sunrise,sunset",
      temperature_unit: "fahrenheit",
      timezone: "auto",
      start_date: shootDateIso,
      end_date: shootDateIso,
    });
    const url = `${FORECAST_URL}?${params}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      daily?: {
        time: string[];
        temperature_2m_max: (number | null)[];
        temperature_2m_min: (number | null)[];
        weather_code: (number | null)[];
        precipitation_probability_max: (number | null)[];
        sunrise: string[];
        sunset: string[];
      };
    };
    if (!data.daily || data.daily.time.length === 0) return null;
    const tMax = data.daily.temperature_2m_max[0];
    const tMin = data.daily.temperature_2m_min[0];
    const code = data.daily.weather_code[0];
    const precip = data.daily.precipitation_probability_max[0];
    const sunrise = data.daily.sunrise[0];
    const sunset = data.daily.sunset[0];
    if (
      tMax === null ||
      tMin === null ||
      code === null ||
      !sunrise ||
      !sunset
    ) {
      return null;
    }
    return {
      tempMax: Math.round(tMax),
      tempMin: Math.round(tMin),
      weatherDescription: WMO_DESCRIPTIONS[code] ?? "Forecast pending",
      precipProbMax: precip ?? 0,
      sunrise,
      sunset,
    };
  } catch (e) {
    logWarn(
      { route: "weather-resolve:forecast" },
      e instanceof Error ? e.message : String(e),
    );
    return null;
  }
}

function buildWeatherSummary(forecast: DailyForecast): string {
  const precipNote =
    forecast.precipProbMax >= 20
      ? `, ${forecast.precipProbMax}% chance of precipitation`
      : "";
  return `${forecast.weatherDescription}. High ${forecast.tempMax}°F, low ${forecast.tempMin}°F${precipNote}.`;
}

function buildWeatherTemp(forecast: DailyForecast): string {
  return `${forecast.tempMax}°F / ${forecast.tempMin}°F`;
}

interface WeatherTargetRow extends LocationInput {
  id: string;
  shootDate: Date;
  weatherSummary: string | null;
  weatherTemp: string | null;
  sunrise: string | null;
  sunset: string | null;
}

type WeatherUpdater = (
  id: string,
  data: Record<string, string>,
) => Promise<void>;

/**
 * The two network steps, injectable. Tests drive the whole resolver
 * without touching Open-Meteo; production passes the real pair.
 */
export interface ForecastDeps {
  geocode: (query: string) => Promise<Coordinates | null>;
  forecast: (
    coords: Coordinates,
    shootDateIso: string,
  ) => Promise<DailyForecast | null>;
}

const LIVE_DEPS: ForecastDeps = {
  geocode: geocodeAddress,
  forecast: fetchForecast,
};

type DailyForecastResult =
  | { ok: true; forecast: DailyForecast }
  | { ok: false; reason: WeatherSkipReason };

/**
 * One call sheet's daily forecast: window check, location pick, geocode,
 * fetch. The single place those four steps are ordered, so the project
 * walk and the per-sheet route cannot drift apart.
 */
async function resolveDailyForecast(
  row: LocationInput & { shootDate: Date },
  now: Date,
  deps: ForecastDeps,
): Promise<DailyForecastResult> {
  if (!isInForecastWindow(row.shootDate, now)) {
    return { ok: false, reason: "not_in_forecast_window" };
  }

  const locPick = pickLocationQuery(row);
  let coords: Coordinates | null = null;
  if (locPick.gps) {
    coords = locPick.gps;
  } else if (locPick.query) {
    coords = await deps.geocode(locPick.query);
    if (!coords) return { ok: false, reason: "geocode_failed" };
  } else {
    return { ok: false, reason: "no_location" };
  }

  const forecast = await deps.forecast(coords, isoDate(row.shootDate));
  if (!forecast) return { ok: false, reason: "fetch_failed" };
  return { ok: true, forecast };
}

/** Null-fill decision, pure. An empty object means nothing to write. */
function buildWeatherUpdates(
  row: Pick<
    WeatherTargetRow,
    "weatherSummary" | "weatherTemp" | "sunrise" | "sunset"
  >,
  forecast: DailyForecast,
): Record<string, string> {
  const updates: Record<string, string> = {};
  if (isStringEmpty(row.weatherSummary)) {
    updates.weatherSummary = buildWeatherSummary(forecast);
  }
  if (isStringEmpty(row.weatherTemp)) {
    updates.weatherTemp = buildWeatherTemp(forecast);
  }
  if (isStringEmpty(row.sunrise)) {
    updates.sunrise = formatTimeOfDay(forecast.sunrise);
  }
  if (isStringEmpty(row.sunset)) {
    updates.sunset = formatTimeOfDay(forecast.sunset);
  }
  return updates;
}

async function walkAndFillWeather(
  rows: WeatherTargetRow[],
  updater: WeatherUpdater,
  now: Date,
  result: WeatherFillResult,
  routeTag: string,
  deps: ForecastDeps = LIVE_DEPS,
): Promise<void> {
  for (const row of rows) {
    const resolved = await resolveDailyForecast(row, now, deps);
    if (!resolved.ok) {
      switch (resolved.reason) {
        case "not_in_forecast_window":
          result.skipped.notInForecastWindow += 1;
          break;
        case "no_location":
          result.skipped.noLocation += 1;
          break;
        case "geocode_failed":
          result.skipped.geocodeFailed += 1;
          break;
        default:
          result.skipped.fetchFailed += 1;
      }
      continue;
    }

    const updates = buildWeatherUpdates(row, resolved.forecast);

    if (Object.keys(updates).length === 0) {
      result.skipped.alreadyFilled += 1;
      continue;
    }

    try {
      await updater(row.id, updates);
      result.callSheetsFilled += 1;
      result.totalFieldsFilled += Object.keys(updates).length;
    } catch (e) {
      logError({ route: `${routeTag}:${row.id}` }, e);
    }
  }
}

/** What one call sheet's sun times resolved to, and what to persist. */
export interface SunTimesFill {
  ok: boolean;
  /** Set only when ok is false. */
  reason?: WeatherSkipReason;
  /** Null-fill: empty when the producer already typed both. */
  updates: { sunrise?: string; sunset?: string };
  /** What the crew will read: the existing value, else the resolved one. */
  sunrise: string | null;
  sunset: string | null;
}

/**
 * Sunrise and sunset for ONE call sheet, from Open-Meteo. No API key, so
 * this works on every workspace, unlike the Tomorrow.io weather block.
 *
 * Never overwrites a value a producer typed. Never throws: the caller is
 * a route that must still answer when the forecast is unavailable, and a
 * blank sun time with a stated reason beats a 500.
 */
export async function resolveCallSheetSunTimes(
  row: LocationInput & {
    shootDate: Date;
    sunrise: string | null;
    sunset: string | null;
  },
  now: Date = new Date(),
  deps: ForecastDeps = LIVE_DEPS,
): Promise<SunTimesFill> {
  const needsSunrise = isStringEmpty(row.sunrise);
  const needsSunset = isStringEmpty(row.sunset);
  if (!needsSunrise && !needsSunset) {
    return {
      ok: true,
      updates: {},
      sunrise: row.sunrise,
      sunset: row.sunset,
    };
  }

  let resolved: DailyForecastResult;
  try {
    resolved = await resolveDailyForecast(row, now, deps);
  } catch (e) {
    logError({ route: "weather-resolve:sun-times" }, e);
    resolved = { ok: false, reason: "fetch_failed" };
  }

  if (!resolved.ok) {
    return {
      ok: false,
      reason: resolved.reason,
      updates: {},
      sunrise: row.sunrise,
      sunset: row.sunset,
    };
  }

  const updates: { sunrise?: string; sunset?: string } = {};
  if (needsSunrise) updates.sunrise = formatTimeOfDay(resolved.forecast.sunrise);
  if (needsSunset) updates.sunset = formatTimeOfDay(resolved.forecast.sunset);

  return {
    ok: true,
    updates,
    sunrise: updates.sunrise ?? row.sunrise,
    sunset: updates.sunset ?? row.sunset,
  };
}

function projectionForWindow(): { startOfToday: Date; futureBound: Date } {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );
  const futureBound = new Date(
    startOfToday.getTime() + (FORECAST_WINDOW_DAYS + 1) * 86_400_000,
  );
  return { startOfToday, futureBound };
}

function emptyResult(projectId: string, scanned: number): WeatherFillResult {
  return {
    projectId,
    callSheetsScanned: scanned,
    callSheetsFilled: 0,
    totalFieldsFilled: 0,
    skipped: {
      notInForecastWindow: 0,
      noLocation: 0,
      geocodeFailed: 0,
      fetchFailed: 0,
      alreadyFilled: 0,
    },
  };
}

const WEATHER_SELECT = {
  id: true,
  shootDate: true,
  locationAddress: true,
  weatherSummary: true,
  weatherTemp: true,
  sunrise: true,
  sunset: true,
  location: {
    select: {
      gps: true,
      address: true,
      city: true,
      state: true,
      zip: true,
      name: true,
    },
  },
} as const;

/**
 * Walk every upcoming CallSheet within the forecast window for one
 * project. For each, null-fill weatherSummary / weatherTemp / sunrise
 * / sunset from Open-Meteo. Never overwrites a non-empty field.
 */
export async function resolveProjectCallSheetWeather(
  projectId: string,
): Promise<WeatherFillResult> {
  const now = new Date();
  const { startOfToday, futureBound } = projectionForWindow();

  const rows = await prisma.callSheet.findMany({
    where: {
      projectId,
      shootDate: { gte: startOfToday, lte: futureBound },
      OR: [
        { weatherSummary: null },
        { weatherTemp: null },
        { sunrise: null },
        { sunset: null },
      ],
    },
    select: WEATHER_SELECT,
  });

  const result = emptyResult(projectId, rows.length);
  await walkAndFillWeather(
    rows,
    (id, data) => prisma.callSheet.update({ where: { id }, data }).then(),
    now,
    result,
    "weather-resolve:callsheet:update",
  );
  return result;
}

/**
 * Same as resolveProjectCallSheetWeather but for TalentCallSheet. The
 * talent variant carries the same weather + location fields, and the
 * same shoot day, so a producer expects parity: if a shoot day's main
 * CallSheet gets weather, the talent sheet for the same day should
 * too. Null-fill only, never overwrites.
 */
export async function resolveProjectTalentCallSheetWeather(
  projectId: string,
): Promise<WeatherFillResult> {
  const now = new Date();
  const { startOfToday, futureBound } = projectionForWindow();

  const rows = await prisma.talentCallSheet.findMany({
    where: {
      projectId,
      shootDate: { gte: startOfToday, lte: futureBound },
      OR: [
        { weatherSummary: null },
        { weatherTemp: null },
        { sunrise: null },
        { sunset: null },
      ],
    },
    select: WEATHER_SELECT,
  });

  const result = emptyResult(projectId, rows.length);
  await walkAndFillWeather(
    rows,
    (id, data) =>
      prisma.talentCallSheet
        .update({ where: { id }, data })
        .then(() => undefined)
        .catch((e) => logError({ route: "weather-resolve:update" }, e)),
    now,
    result,
    "weather-resolve:talentcallsheet:update",
  );
  return result;
}

/**
 * Everything a route needs to read off a CallSheet or TalentCallSheet
 * before asking for sun times. Exported so the per-sheet routes select
 * the same columns the resolver actually reads.
 */
export const SUN_TIMES_SELECT = {
  id: true,
  shootDate: true,
  locationAddress: true,
  sunrise: true,
  sunset: true,
  location: {
    select: {
      gps: true,
      address: true,
      city: true,
      state: true,
      zip: true,
      name: true,
    },
  },
} as const;

// Exported for tests. The internal helpers are kept private to the
// module otherwise; tests only need the formatter + the window check
// to verify edge cases like timezone boundaries and forecast cap, plus
// the null-fill decision and the project walk with injected network.
export const __testing = {
  isInForecastWindow,
  formatTimeOfDay,
  buildWeatherSummary,
  buildWeatherTemp,
  buildWeatherUpdates,
  parseGpsString,
  pickLocationQuery,
  resolveDailyForecast,
  walkAndFillWeather,
  emptyResult,
  FORECAST_WINDOW_DAYS,
};

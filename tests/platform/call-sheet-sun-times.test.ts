/**
 * lib/production-intelligence/weather-resolve.ts shipped a __testing export
 * and no tests. It also shipped with zero importers: a complete, keyless
 * sunrise/sunset resolver that nothing called, while the call sheet editor
 * captioned both fields "auto from weather".
 *
 * These cover the three things that decide whether a crew reads a real light
 * time off a printed sheet: the clock format the print layer renders verbatim,
 * the forecast-window boundary, and the null-fill skip that must never
 * overwrite a time a producer typed.
 *
 * No network. The two HTTP steps are injected.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveCallSheetSunTimes,
  __testing,
  type ForecastDeps,
} from "../../lib/production-intelligence/weather-resolve";

const { formatTimeOfDay, isInForecastWindow, buildWeatherUpdates, walkAndFillWeather, emptyResult, FORECAST_WINDOW_DAYS } =
  __testing;

const DAY_MS = 86_400_000;

const FORECAST = {
  tempMax: 78,
  tempMin: 61,
  weatherDescription: "Clear",
  precipProbMax: 5,
  // Open-Meteo returns local wall-clock with timezone=auto, no offset suffix.
  sunrise: "2026-08-14T06:52",
  sunset: "2026-08-14T20:07",
};

function depsReturning(forecast: typeof FORECAST | null): ForecastDeps {
  return {
    geocode: async () => ({ lat: 32.75, lng: -97.33 }),
    forecast: async () => forecast,
  };
}

const NO_GEOCODE: ForecastDeps = {
  geocode: async () => null,
  forecast: async () => {
    throw new Error("must not fetch a forecast without coordinates");
  },
};

const FORBIDDEN_NETWORK: ForecastDeps = {
  geocode: async () => {
    throw new Error("must not geocode");
  },
  forecast: async () => {
    throw new Error("must not fetch");
  },
};

function sheet(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: "cs_1",
    shootDate: new Date(Date.now() + 2 * DAY_MS),
    locationAddress: "100 Real St, Fort Worth, TX, 76104",
    location: null,
    weatherSummary: null,
    weatherTemp: null,
    sunrise: null,
    sunset: null,
    ...over,
  } as never;
}

/* ── Clock format ── */

test("formatTimeOfDay produces the clock label the printed crew sheet renders", () => {
  // lib/call-sheet-print.tsx prints callSheet.sunrise verbatim, and
  // lib/example-project-seed.ts seeds "6:52 AM". Anything else reaches a crew.
  assert.equal(formatTimeOfDay("2026-08-14T06:52"), "6:52 AM");
  assert.equal(formatTimeOfDay("2026-08-14T20:07"), "8:07 PM");
});

test("formatTimeOfDay reads noon and midnight as a person does, not as hour 0 or 12", () => {
  assert.equal(formatTimeOfDay("2026-08-14T00:04"), "12:04 AM");
  assert.equal(formatTimeOfDay("2026-08-14T12:00"), "12:00 PM");
  assert.equal(formatTimeOfDay("2026-08-14T12:59"), "12:59 PM");
  assert.equal(formatTimeOfDay("2026-08-14T13:00"), "1:00 PM");
});

test("formatTimeOfDay returns the input untouched when it cannot parse it", () => {
  // Better a visibly wrong string than a confidently wrong time.
  assert.equal(formatTimeOfDay("not-a-timestamp"), "not-a-timestamp");
});

/* ── Forecast window boundary ── */

test("the forecast window closes exactly at the 14 day cap", () => {
  const now = new Date("2026-08-01T12:00:00.000Z");
  const at = (days: number) => new Date(now.getTime() + days * DAY_MS);

  assert.equal(FORECAST_WINDOW_DAYS, 14);
  assert.equal(isInForecastWindow(at(FORECAST_WINDOW_DAYS), now), true);
  assert.equal(isInForecastWindow(at(FORECAST_WINDOW_DAYS + 0.01), now), false);
  assert.equal(isInForecastWindow(at(15), now), false);
});

test("the forecast window reaches back half a day so today's shoot still resolves", () => {
  const now = new Date("2026-08-01T12:00:00.000Z");
  const at = (days: number) => new Date(now.getTime() + days * DAY_MS);

  assert.equal(isInForecastWindow(at(0), now), true);
  assert.equal(isInForecastWindow(at(-0.5), now), true);
  assert.equal(isInForecastWindow(at(-0.51), now), false);
  assert.equal(isInForecastWindow(at(-1), now), false);
});

test("a shoot beyond the window is reported, not guessed at", async () => {
  const fill = await resolveCallSheetSunTimes(
    sheet({ shootDate: new Date(Date.now() + 30 * DAY_MS) }),
    new Date(),
    FORBIDDEN_NETWORK,
  );
  assert.equal(fill.ok, false);
  assert.equal(fill.reason, "not_in_forecast_window");
  assert.deepEqual(fill.updates, {});
});

/* ── Null-fill / already-filled skip ── */

test("buildWeatherUpdates fills only the blank columns", () => {
  const updates = buildWeatherUpdates(
    { weatherSummary: "Clear", weatherTemp: null, sunrise: "6:52 AM", sunset: null },
    FORECAST,
  );
  assert.deepEqual(Object.keys(updates).sort(), ["sunset", "weatherTemp"]);
  assert.equal(updates.sunset, "8:07 PM");
});

test("buildWeatherUpdates writes nothing when the producer already filled the sheet", () => {
  const updates = buildWeatherUpdates(
    { weatherSummary: "Clear", weatherTemp: "78/61", sunrise: "6:52 AM", sunset: "8:07 PM" },
    FORECAST,
  );
  assert.deepEqual(updates, {});
});

test("whitespace does not read as a filled sun time", () => {
  const updates = buildWeatherUpdates(
    { weatherSummary: "Clear", weatherTemp: "78/61", sunrise: "   ", sunset: "" },
    FORECAST,
  );
  assert.deepEqual(Object.keys(updates).sort(), ["sunrise", "sunset"]);
});

test("the project walk counts an already-filled sheet as skipped and does not write it", async () => {
  const writes: string[] = [];
  const result = emptyResult("proj_1", 1);
  await walkAndFillWeather(
    [
      sheet({
        weatherSummary: "Clear",
        weatherTemp: "78/61",
        sunrise: "6:52 AM",
        sunset: "8:07 PM",
      }),
    ],
    async (id: string) => {
      writes.push(id);
    },
    new Date(),
    result,
    "test",
    depsReturning(FORECAST),
  );

  assert.deepEqual(writes, []);
  assert.equal(result.skipped.alreadyFilled, 1);
  assert.equal(result.callSheetsFilled, 0);
  assert.equal(result.totalFieldsFilled, 0);
});

test("the project walk writes the four columns on a blank sheet", async () => {
  const writes: Array<Record<string, string>> = [];
  const result = emptyResult("proj_1", 1);
  await walkAndFillWeather(
    [sheet()],
    async (_id: string, data: Record<string, string>) => {
      writes.push(data);
    },
    new Date(),
    result,
    "test",
    depsReturning(FORECAST),
  );

  assert.equal(writes.length, 1);
  assert.equal(writes[0].sunrise, "6:52 AM");
  assert.equal(writes[0].sunset, "8:07 PM");
  assert.equal(result.totalFieldsFilled, 4);
});

/* ── Per-sheet resolver, the one the routes call ── */

test("resolveCallSheetSunTimes short-circuits without touching the network when both times are set", async () => {
  const fill = await resolveCallSheetSunTimes(
    sheet({ sunrise: "6:52 AM", sunset: "8:07 PM" }),
    new Date(),
    FORBIDDEN_NETWORK,
  );
  assert.equal(fill.ok, true);
  assert.deepEqual(fill.updates, {});
  assert.equal(fill.sunrise, "6:52 AM");
  assert.equal(fill.sunset, "8:07 PM");
});

test("resolveCallSheetSunTimes fills only the missing half and keeps the typed one", async () => {
  const fill = await resolveCallSheetSunTimes(
    sheet({ sunrise: "7:00 AM" }),
    new Date(),
    depsReturning(FORECAST),
  );
  assert.equal(fill.ok, true);
  assert.deepEqual(fill.updates, { sunset: "8:07 PM" });
  assert.equal(fill.sunrise, "7:00 AM", "a time the producer typed is never overwritten");
  assert.equal(fill.sunset, "8:07 PM");
});

test("resolveCallSheetSunTimes reports a location it cannot place instead of failing silently", async () => {
  const fill = await resolveCallSheetSunTimes(sheet(), new Date(), NO_GEOCODE);
  assert.equal(fill.ok, false);
  assert.equal(fill.reason, "geocode_failed");
  assert.deepEqual(fill.updates, {});
});

test("resolveCallSheetSunTimes reports a call sheet with no location at all", async () => {
  const fill = await resolveCallSheetSunTimes(
    sheet({ locationAddress: null, location: null }),
    new Date(),
    FORBIDDEN_NETWORK,
  );
  assert.equal(fill.ok, false);
  assert.equal(fill.reason, "no_location");
});

test("resolveCallSheetSunTimes reports an unanswered forecast rather than throwing at the route", async () => {
  const fill = await resolveCallSheetSunTimes(
    sheet(),
    new Date(),
    depsReturning(null),
  );
  assert.equal(fill.ok, false);
  assert.equal(fill.reason, "fetch_failed");
});

test("resolveCallSheetSunTimes prefers GPS on the linked location over geocoding the address", async () => {
  let geocoded = false;
  const fill = await resolveCallSheetSunTimes(
    sheet({
      location: {
        gps: "32.7555, -97.3308",
        address: null,
        city: null,
        state: null,
        zip: null,
        name: null,
      },
    }),
    new Date(),
    {
      geocode: async () => {
        geocoded = true;
        return null;
      },
      forecast: async () => FORECAST,
    },
  );
  assert.equal(geocoded, false, "geocoding is the lossy step and must be skipped when GPS exists");
  assert.equal(fill.ok, true);
  assert.equal(fill.sunrise, "6:52 AM");
});

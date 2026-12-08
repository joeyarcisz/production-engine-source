/**
 * Nearest-hospital lookup via Google Places + Distance Matrix.
 *
 * Given a call sheet's locationAddress, returns the closest hospital with
 * its name, address, phone, and human-readable drive distance/duration.
 * Falls back gracefully when GOOGLE_MAPS_API_KEY is unset or no hospital
 * is reachable.
 *
 * Two API hops:
 *  1. /place/nearbysearch  → pick top hospital result near the location
 *  2. /distancematrix      → drive distance + duration from location → hospital
 *
 * We also call /place/details once to pull the formatted phone number,
 * which the nearby search doesn't return.
 */

export interface HospitalRecord {
  name: string;
  address: string;
  phone: string;
  distance: string;
}

export type LookupResult =
  | { ok: true; hospital: HospitalRecord }
  | { ok: false; reason: "no_key" | "no_location" | "no_results" | "api_error"; message?: string };

interface GeocodeResult {
  results: Array<{ geometry: { location: { lat: number; lng: number } } }>;
  status: string;
}

interface NearbySearchResult {
  results: Array<{
    place_id: string;
    name: string;
    vicinity?: string;
    geometry: { location: { lat: number; lng: number } };
  }>;
  status: string;
  error_message?: string;
}

interface PlaceDetailsResult {
  result?: {
    formatted_phone_number?: string;
    international_phone_number?: string;
    formatted_address?: string;
  };
  status: string;
}

interface DistanceMatrixResult {
  rows: Array<{
    elements: Array<{
      status: string;
      distance?: { text: string };
      duration?: { text: string };
    }>;
  }>;
  status: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export async function findNearestHospital(locationAddress: string): Promise<LookupResult> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (!apiKey) return { ok: false, reason: "no_key" };
  if (!locationAddress?.trim()) return { ok: false, reason: "no_location" };

  try {
    // 1. Geocode the location address to lat/lng for the nearby search.
    const geoUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    geoUrl.searchParams.set("address", locationAddress.trim());
    geoUrl.searchParams.set("key", apiKey);
    const geo = await fetchJson<GeocodeResult>(geoUrl.toString());
    if (geo.status !== "OK" || geo.results.length === 0) {
      return { ok: false, reason: "no_results", message: `Geocode: ${geo.status}` };
    }
    const { lat, lng } = geo.results[0].geometry.location;

    // 2. Nearby search for hospital. Rank by distance to get the closest first.
    const nearbyUrl = new URL("https://maps.googleapis.com/maps/api/place/nearbysearch/json");
    nearbyUrl.searchParams.set("location", `${lat},${lng}`);
    nearbyUrl.searchParams.set("rankby", "distance");
    nearbyUrl.searchParams.set("type", "hospital");
    nearbyUrl.searchParams.set("key", apiKey);
    const nearby = await fetchJson<NearbySearchResult>(nearbyUrl.toString());
    if (nearby.status !== "OK" || nearby.results.length === 0) {
      return { ok: false, reason: "no_results", message: nearby.error_message ?? nearby.status };
    }
    const hospital = nearby.results[0];

    // 3. Place details for the phone number + formatted address.
    const detailsUrl = new URL("https://maps.googleapis.com/maps/api/place/details/json");
    detailsUrl.searchParams.set("place_id", hospital.place_id);
    detailsUrl.searchParams.set("fields", "formatted_phone_number,international_phone_number,formatted_address");
    detailsUrl.searchParams.set("key", apiKey);
    const details = await fetchJson<PlaceDetailsResult>(detailsUrl.toString());

    // 4. Drive distance + duration.
    const dmUrl = new URL("https://maps.googleapis.com/maps/api/distancematrix/json");
    dmUrl.searchParams.set("origins", `${lat},${lng}`);
    dmUrl.searchParams.set("destinations", `place_id:${hospital.place_id}`);
    dmUrl.searchParams.set("units", "imperial");
    dmUrl.searchParams.set("key", apiKey);
    const dm = await fetchJson<DistanceMatrixResult>(dmUrl.toString());
    const element = dm.rows[0]?.elements[0];

    let distance = "";
    if (element?.status === "OK" && element.distance && element.duration) {
      distance = `${element.distance.text} (${element.duration.text})`;
    }

    return {
      ok: true,
      hospital: {
        name: hospital.name,
        address: details.result?.formatted_address ?? hospital.vicinity ?? "",
        phone: details.result?.formatted_phone_number ?? details.result?.international_phone_number ?? "",
        distance,
      },
    };
  } catch (err) {
    return { ok: false, reason: "api_error", message: err instanceof Error ? err.message : "unknown" };
  }
}

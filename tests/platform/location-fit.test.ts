import assert from "node:assert/strict";
import test from "node:test";
import { rankLocationListings } from "../../lib/location-fit";
import { compareLocationListingPriority, locationMarketPriority } from "../../lib/location-market-priority";
const listing = (id: string, name: string, region: string | null, sourceUrl: string | null = null) => ({ id, name, region, sourceUrl, address: null, source: null, baselineKey: null });
test("location fit favors the tenant-selected market and matching production need", () => { const result = rankLocationListings([listing("a", "Warehouse Stage", "East"), listing("b", "Quiet Interview Studio", "West")], "quiet interview", { region: "West" }); assert.equal(result.matches[0]?.listing.id, "b"); assert.ok(result.matches[0]!.score > result.matches[1]!.score); });
test("location priority is generic and uses the supplied preferred region", () => { const west = listing("w", "West", "West"); const east = listing("e", "East", "East"); assert.equal(locationMarketPriority(west, "West"), 0); assert.ok(compareLocationListingPriority(west, east, "West") < 0); assert.ok(compareLocationListingPriority(east, west, "East") < 0); });
test("missing addresses are surfaced as verification watchouts", () => { const result = rankLocationListings([listing("a", "Studio", null)], "studio"); assert.deepEqual(result.matches[0]?.watchouts, ["Address needs confirmation"]); });

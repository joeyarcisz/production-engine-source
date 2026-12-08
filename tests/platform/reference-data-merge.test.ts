/**
 * Pure shadow-merge contract (phase 4). mergeShadowed is DB-free: a tenant row
 * shadows a baseline row by baselineKey; tenant rows with null baselineKey are
 * additions; baseline rows with no tenant match survive. No tenancy, no I/O.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { mergeShadowed } from "../../lib/reference-data";

type Row = { id: string; baselineKey: string | null; label: string };

test("tenant row shadows the baseline row sharing its baselineKey", () => {
  const tenant: Row[] = [{ id: "t1", baselineKey: "gaffer", label: "tenant gaffer" }];
  const baseline: Row[] = [
    { id: "b1", baselineKey: "gaffer", label: "baseline gaffer" },
    { id: "b2", baselineKey: "grip", label: "baseline grip" },
  ];
  const merged = mergeShadowed(tenant, baseline);
  assert.deepEqual(
    merged.map((r) => r.label),
    ["tenant gaffer", "baseline grip"]
  );
});

test("tenant rows with null baselineKey are pure additions", () => {
  const tenant: Row[] = [{ id: "t1", baselineKey: null, label: "custom" }];
  const baseline: Row[] = [{ id: "b1", baselineKey: "grip", label: "baseline grip" }];
  const merged = mergeShadowed(tenant, baseline);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged.map((r) => r.label).sort(), ["baseline grip", "custom"]);
});

test("baseline rows with null baselineKey always survive (never shadowed)", () => {
  const tenant: Row[] = [{ id: "t1", baselineKey: null, label: "custom" }];
  const baseline: Row[] = [{ id: "b1", baselineKey: null, label: "baseline extra" }];
  const merged = mergeShadowed(tenant, baseline);
  assert.equal(merged.length, 2);
});

test("empty tenant rows yields the full baseline", () => {
  const baseline: Row[] = [
    { id: "b1", baselineKey: "a", label: "A" },
    { id: "b2", baselineKey: "b", label: "B" },
  ];
  assert.deepEqual(mergeShadowed<Row>([], baseline).map((r) => r.id), ["b1", "b2"]);
});

test("tenant rows always come first, then surviving baseline", () => {
  const tenant: Row[] = [{ id: "t1", baselineKey: "x", label: "T" }];
  const baseline: Row[] = [{ id: "b1", baselineKey: "y", label: "B" }];
  const merged = mergeShadowed(tenant, baseline);
  assert.equal(merged[0].id, "t1");
  assert.equal(merged[1].id, "b1");
});

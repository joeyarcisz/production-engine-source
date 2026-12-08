import assert from "node:assert/strict";
import test from "node:test";
import { buildDeterministicGearPlan, projectEquipmentDailyTotalCents, rankGearForNeed } from "../../lib/project-gear-intelligence";
const items = [{ id: "camera", name: "Cinema Camera", category: "Camera", dailyRateCents: 80000, active: true }, { id: "lens", name: "Cinema Prime Lens Set", category: "Lenses", dailyRateCents: 30000, active: true }, { id: "retired", name: "Old Camera", category: "Camera", dailyRateCents: 100, active: false }];
test("gear ranking is active and deterministic", () => { const ranked = rankGearForNeed(items, { label: "Camera", terms: ["camera", "cinema"] }).map((item) => item.id); assert.equal(ranked[0], "camera"); assert.ok(!ranked.includes("retired")); });
test("gear plans remain cents-native", () => assert.equal(buildDeterministicGearPlan(items, [{ label: "Lens", terms: ["lens"], quantity: 2 }])[0]?.dailyCostCents, 60000));
test("manifest totals are server-recomputed", () => assert.equal(projectEquipmentDailyTotalCents([{ dailyRateCents: 12500, quantity: 2 }, { dailyRateCents: null, quantity: 9 }]), 25000));

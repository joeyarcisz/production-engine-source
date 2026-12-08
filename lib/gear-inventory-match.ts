import { prisma } from "@/lib/prisma";
import { buildAdminInventoryWhere } from "@/lib/admin-inventory-scope";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";

export interface InventoryMatch {
  gearItemId: string;
  name: string;
  category: string | null;
  dailyRateDollars: number | null;
  quantityOwned: number;
  heldForProject: boolean;
  score: number;
}

const MIN_SCORE = 0.45;
const MAX_MATCHES_PER_SUGGESTION = 3;
const GENERIC_TOKENS = new Set([
  "camera",
  "cameras",
  "body",
  "bodies",
  "lens",
  "lenses",
  "kit",
  "kits",
  "set",
  "sets",
  "system",
  "systems",
  "drone",
  "drones",
  "aerial",
  "cinema",
  "grade",
  "equivalent",
  "package",
  "packages",
  "combo",
  "rig",
  "rigs",
  "the",
  "and",
  "for",
  "with",
  "plus",
  "or",
]);

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/(\d)\s*x\s*(\d)/g, "$1 $2")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !GENERIC_TOKENS.has(token));
}

export async function matchInventoryForProjectSuggestions(input: {
  tenantId: string;
  projectId: string;
  suggestions: { id: string; itemName: string; category: string | null }[];
}): Promise<Record<string, InventoryMatch[]>> {
  const result: Record<string, InventoryMatch[]> = {};
  for (const suggestion of input.suggestions) result[suggestion.id] = [];
  if (input.suggestions.length === 0) return result;

  // Planning scope: matching a shot-list suggestion against gear the producer
  // owns must not skip any of it. See lib/admin-inventory-scope.ts.
  const items = await prisma.gearItem.findMany({
    where: { ...buildAdminInventoryWhere(), tenantId: input.tenantId, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
    select: {
      id: true,
      name: true,
      dailyRateCents: true,
      quantity: true,
      category: true,
    },
  });
  if (items.length === 0) return result;

  const holds = await prisma.hold.findMany({
    where: {
      tenantId: input.tenantId,
      projectId: input.projectId,
      gearItemId: { not: null },
      status: { in: ["pending", "confirmed"] },
    },
    select: { gearItemId: true },
  });
  const heldIds = new Set(
    holds
      .map((hold) => hold.gearItemId)
      .filter((id): id is string => id !== null),
  );

  const itemTokens = items.map((item) => ({
    item,
    tokens: new Set(tokenize(item.name)),
  }));
  const documentFrequency = new Map<string, number>();
  for (const { tokens } of itemTokens) {
    for (const token of tokens) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }
  const total = items.length;
  const inverseDocumentFrequency = (token: string) =>
    Math.log((total + 1) / ((documentFrequency.get(token) ?? 0) + 1)) + 1;
  const weightOf = (tokens: Iterable<string>) => {
    let sum = 0;
    for (const token of tokens) sum += inverseDocumentFrequency(token);
    return sum;
  };
  const itemWeights = itemTokens.map(({ tokens }) => weightOf(tokens));

  for (const suggestion of input.suggestions) {
    const suggestionTokens = Array.from(new Set(tokenize(suggestion.itemName)));
    const suggestionWeight = weightOf(suggestionTokens);
    if (suggestionWeight <= 0) continue;

    result[suggestion.id] = itemTokens
      .map(({ item, tokens }, index) => {
        let shared = 0;
        for (const token of suggestionTokens) {
          if (tokens.has(token)) shared += inverseDocumentFrequency(token);
        }
        const denominator = Math.max(suggestionWeight, itemWeights[index] ?? 0);
        return { item, score: denominator > 0 ? shared / denominator : 0 };
      })
      .filter((candidate) => candidate.score >= MIN_SCORE)
      .sort((left, right) => right.score - left.score)
      .slice(0, MAX_MATCHES_PER_SUGGESTION)
      .map(({ item, score }) => ({
        gearItemId: item.id,
        name: item.name,
        category: item.category,
        dailyRateDollars:
          item.dailyRateCents === null ? null : item.dailyRateCents / 100,
        quantityOwned: item.quantity,
        heldForProject: heldIds.has(item.id),
        score: Math.round(score * 100) / 100,
      }));
  }

  return result;
}

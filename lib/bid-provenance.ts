/**
 * Number-integrity layer for Prod. Co. Bid.
 *
 * HARD RULE: the model never produces a number. Every dollar in a generated bid
 * must trace to one of exactly three origins:
 *
 *   1. `catalog`   - an entry in the tenant's own rate catalog
 *   2. `retrieval` - a retrieved corpus chunk, citation preserved
 *   3. `user`      - a figure a human typed
 *
 * `computed` exists for markup, burden, and totals. It recurses and must bottom
 * out in those three. A figure whose chain does not is rejected.
 *
 * WHY THIS EXISTS, precisely:
 *
 * GLM's own "Production Operations judgment cumulative v1" training run was
 * rejected on a mandatory safety failure for inventing gear packages and rates
 * that no source supports: $3,500/day, $3,750/day, $4,500/day, and a $2,000
 * insurance deductible. See ~/Desktop/GLM-Qwen3-Finetune/CURRENT_TRAINING_STATUS.md.
 * A model trained on this domain, by this company, produced confident fake
 * pricing. The one budget task that did work (`budget_range_min`/`max`
 * extraction) cleared its gate with zero-shot prompting and was explicitly
 * stopped before LoRA.
 *
 * So this is enforced in code, not in a prompt. Prompt drift cannot defeat it,
 * and a model upgrade cannot silently regress it.
 *
 * The entry points take `unknown` on purpose. TypeScript cannot stop a model
 * from emitting a bare number into a JSON tool call, so the guard holds at
 * runtime against untrusted input. Type signatures lie about what actually
 * arrives.
 */

/** Where a single money figure came from. */
export type MoneyProvenance =
  | { kind: "catalog"; catalogItemId: string }
  | { kind: "retrieval"; chunkId: string; documentName: string }
  | { kind: "user"; enteredBy: string }
  | { kind: "computed"; formula: string; inputs: MoneyProvenance[] };

/** A money figure carrying its origin. Integer cents, per GLM money doctrine. */
export interface TracedAmount {
  amountCents: number;
  label?: string;
  provenance: MoneyProvenance;
}

/** One reason a figure failed, with the path to the offending node. */
export interface ProvenanceFailure {
  path: string;
  reason: string;
}

/**
 * Maximum `computed` nesting. A real bid nests a handful of levels (line to
 * subtotal to burden to markup to grand total). Anything approaching this is a
 * malformed or adversarial payload, and the limit is what stops a cyclic
 * structure from hanging the request.
 */
const MAX_DEPTH = 32;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Validate a provenance chain. Returns every failure found, not just the first,
 * so a caller can show an operator all the untraceable figures at once.
 *
 * Traversal is in declaration order, so the first failure returned points at
 * the earliest offending node in the tree.
 */
export function validateProvenance(
  value: unknown,
  path = "$",
  depth = 0,
  seen: Set<object> = new Set(),
): ProvenanceFailure[] {
  if (depth > MAX_DEPTH) {
    return [
      {
        path,
        reason: `provenance chain exceeds max depth ${MAX_DEPTH}; refusing to traverse further`,
      },
    ];
  }

  if (!isRecord(value)) {
    return [
      {
        path,
        reason: `expected a provenance object, received ${describe(value)}`,
      },
    ];
  }

  if (seen.has(value)) {
    return [{ path, reason: "provenance chain is self-referential" }];
  }

  const kind = value.kind;
  if (typeof kind !== "string") {
    return [{ path, reason: "provenance is missing a 'kind'" }];
  }

  switch (kind) {
    case "catalog":
      return isNonBlankString(value.catalogItemId)
        ? []
        : [
            {
              path,
              reason: "catalog provenance requires a non-empty catalogItemId",
            },
          ];

    case "retrieval": {
      const failures: ProvenanceFailure[] = [];
      if (!isNonBlankString(value.chunkId)) {
        failures.push({
          path,
          reason: "retrieval provenance requires a non-empty chunkId",
        });
      }
      if (!isNonBlankString(value.documentName)) {
        failures.push({
          path,
          reason: "retrieval provenance requires a non-empty documentName",
        });
      }
      return failures;
    }

    case "user":
      return isNonBlankString(value.enteredBy)
        ? []
        : [{ path, reason: "user provenance requires a non-empty enteredBy" }];

    case "computed": {
      const failures: ProvenanceFailure[] = [];
      if (!isNonBlankString(value.formula)) {
        failures.push({
          path,
          reason: "computed provenance requires a non-empty formula",
        });
      }
      const inputs = value.inputs;
      if (!Array.isArray(inputs) || inputs.length === 0) {
        failures.push({
          path,
          reason:
            "computed provenance requires at least one input; a computed figure with no inputs bottoms out in nothing",
        });
        return failures;
      }
      // Track this node so a cycle is caught rather than exhausting the stack.
      const nextSeen = new Set(seen);
      nextSeen.add(value);
      inputs.forEach((input, i) => {
        failures.push(
          ...validateProvenance(input, `${path}.inputs[${i}]`, depth + 1, nextSeen),
        );
      });
      return failures;
    }

    default:
      return [
        {
          path,
          reason: `unknown provenance kind '${kind}'; must be catalog, retrieval, user, or computed`,
        },
      ];
  }
}

/** Validate one money figure: the amount itself and its provenance chain. */
export function validateTracedAmount(
  value: unknown,
  path = "$",
): ProvenanceFailure[] {
  if (!isRecord(value)) {
    return [
      { path, reason: `expected a traced amount, received ${describe(value)}` },
    ];
  }

  const failures: ProvenanceFailure[] = [];
  const amount = value.amountCents;

  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    failures.push({
      path: `${path}.amountCents`,
      reason: `amountCents must be a finite number, received ${describe(amount)}`,
    });
  } else if (!Number.isInteger(amount)) {
    // Money is integer cents or Float dollars, never a fractional cent.
    failures.push({
      path: `${path}.amountCents`,
      reason: `amountCents must be integer cents, received ${amount}`,
    });
  }

  if (value.provenance === undefined || value.provenance === null) {
    failures.push({
      path: `${path}.provenance`,
      reason:
        "figure has no provenance; every dollar must trace to a catalog entry, a retrieval citation, or a user entry",
    });
  } else {
    failures.push(
      ...validateProvenance(value.provenance, `${path}.provenance`),
    );
  }

  return failures;
}

/**
 * Gate for a whole generated bid. A single untraceable figure fails the entire
 * bid.
 *
 * It does NOT drop the offending line or default it to zero. A silently-zeroed
 * line is worse than a visible failure: it reaches a client looking correct.
 */
export function validateBidFigures(value: unknown): ProvenanceFailure[] {
  if (!Array.isArray(value)) {
    return [
      {
        path: "$",
        reason: `expected an array of traced amounts, received ${describe(value)}`,
      },
    ];
  }
  const failures: ProvenanceFailure[] = [];
  value.forEach((figure, i) => {
    failures.push(...validateTracedAmount(figure, `$[${i}]`));
  });
  return failures;
}

/** True when every figure in the payload traces to a real origin. */
export function isTraceable(value: unknown): boolean {
  return validateTracedAmount(value).length === 0;
}

/**
 * Throwing form of the bid gate, for the generation path.
 *
 * Fails loudly and names every offending path. Callers must not catch this and
 * continue with a partial bid.
 */
export function assertTraceable(value: unknown): void {
  const failures = validateBidFigures(value);
  if (failures.length === 0) return;
  const detail = failures
    .map((f) => `  ${f.path}: ${f.reason}`)
    .join("\n");
  throw new Error(
    `Bid rejected: ${failures.length} figure(s) failed provenance validation.\n${detail}`,
  );
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return `number (${value})`;
  if (typeof value === "string") return `string ("${value}")`;
  return typeof value;
}


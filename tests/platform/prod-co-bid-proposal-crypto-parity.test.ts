import assert from "node:assert/strict";
import test from "node:test";

import {
  PROPOSAL_PROJECTION_VERSION,
  canonicalProposalJson,
  dollarsToProposalCents,
  hashProposalContent,
  hashProposalOption,
  verifyStoredProposalProjection,
} from "../../lib/prod-co-bid/proposal-projection";
import {
  deriveProposalAccessToken,
  digestPresentedProposalToken,
  readProposalTokenKeys,
} from "../../lib/prod-co-bid/proposal-token";
import { readEstimateBoundScope } from "../../lib/prod-co-bid/reviewed-scope";

const shared = {
  senderName: "Synthetic Production Company",
  projectTitle: "Synthetic Launch Film",
  clientName: "Synthetic Client",
  revisionNumber: 1,
  issuedAt: "2026-08-20T12:00:00.000Z",
  expiresAt: "2026-09-20T12:00:00.000Z",
  termsText: "Synthetic QA terms only.",
};

const option = {
  position: 1,
  label: "A",
  recommendationPosture: "recommended",
  title: "Lean launch",
  estimateNumber: "EST-QA-001",
  viewMode: "detailed",
  clientNotes: null,
  reviewedScope: {
    summary: "One synthetic production day.",
    market: "Dallas",
    projectType: "commercial",
    shootDays: 1,
    confidence: "medium",
    assumptions: ["Client supplies approved product."],
    exclusions: ["Paid media is excluded."],
    risks: [],
    deliverables: [
      {
        platform: "youtube",
        aspect: "16:9",
        runtime: "30 seconds",
        language: "English",
        versions: 1,
        legalCopy: null,
      },
    ],
  },
  lineItems: [
    {
      id: "line-1",
      sortOrder: 1,
      label: "Producer",
      quantity: 1,
      days: 1,
      rateType: "DAY",
      rateValue: 500,
      unitCents: 50000,
      lineTotalCents: 50000,
    },
  ],
  totalCents: 50000,
  currency: "USD",
};

test("proposal projection seals every public field and rejects stored tampering", () => {
  assert.equal(PROPOSAL_PROJECTION_VERSION, "prod-co-bid.proposal.v1");
  assert.equal(
    canonicalProposalJson({ z: 1, a: { y: 2, b: 3 } }),
    '{"a":{"b":3,"y":2},"z":1}',
  );
  assert.equal(dollarsToProposalCents(500), 50000);
  assert.throws(() => dollarsToProposalCents(0.001));

  const optionHash = hashProposalOption(option);
  const contentHash = hashProposalContent({ shared, options: [option] });
  const stored = {
    projectionVersion: PROPOSAL_PROJECTION_VERSION,
    sharedSnapshotJson: canonicalProposalJson(shared),
    options: [{ snapshotJson: canonicalProposalJson(option), optionHash }],
    contentHash,
  };
  assert.equal(verifyStoredProposalProjection(stored).kind, "ready");
  assert.deepEqual(
    verifyStoredProposalProjection({ ...stored, contentHash: "0".repeat(64) }),
    { kind: "invalid" },
  );
  assert.deepEqual(
    verifyStoredProposalProjection({
      ...stored,
      sharedSnapshotJson: canonicalProposalJson({
        ...shared,
        termsText: "tampered",
      }),
    }),
    { kind: "invalid" },
  );
});

test("proposal tokens are deterministic, digest-only, and strictly keyed", () => {
  const secret = Buffer.alloc(32, 7);
  const env = {
    PROD_CO_BID_PROPOSAL_TOKEN_KEYS: JSON.stringify({
      1: secret.toString("base64"),
    }),
    PROD_CO_BID_PROPOSAL_TOKEN_ACTIVE_KEY_VERSION: "1",
  } as unknown as NodeJS.ProcessEnv;
  const keyring = readProposalTokenKeys(env);
  const input = {
    revisionId: "revision-1",
    idempotencyKey: "4e5d6f73-8b5c-4e27-a81a-9786e6db31ab",
    keyVersion: 1,
    secret,
  };
  const first = deriveProposalAccessToken(input);
  const replay = deriveProposalAccessToken(input);
  assert.deepEqual(first, replay);
  assert.match(first.rawToken, /^ppr_1_[A-Za-z0-9_-]{43}$/);
  assert.doesNotMatch(first.tokenDigest, new RegExp(first.rawToken));
  assert.deepEqual(
    digestPresentedProposalToken({
      rawToken: first.rawToken,
      keys: keyring.keys,
    }),
    {
      keyVersion: 1,
      tokenDigest: first.tokenDigest,
      tokenFingerprint: first.tokenFingerprint,
    },
  );
  assert.equal(
    digestPresentedProposalToken({
      rawToken: "ppr_2_" + "A".repeat(43),
      keys: keyring.keys,
    }),
    null,
  );
  assert.throws(() =>
    readProposalTokenKeys({
      PROD_CO_BID_PROPOSAL_TOKEN_KEYS: JSON.stringify({
        1: Buffer.alloc(31).toString("base64"),
      }),
      PROD_CO_BID_PROPOSAL_TOKEN_ACTIVE_KEY_VERSION: "1",
    } as unknown as NodeJS.ProcessEnv),
  );
});

test("reviewed scope accepts exactly one tenant-scoped deliverable matrix", () => {
  const persisted = {
    ...option.reviewedScope,
    assumptions: option.reviewedScope.assumptions.map((text) => ({ text })),
    exclusions: option.reviewedScope.exclusions.map((text) => ({ text })),
    deliverableMatrix: [{ rows: option.reviewedScope.deliverables }],
  };
  assert.equal(readEstimateBoundScope([persisted]).kind, "ready");
  assert.equal(
    readEstimateBoundScope([
      {
        ...persisted,
        deliverableMatrix: [
          persisted.deliverableMatrix[0],
          persisted.deliverableMatrix[0],
        ],
      },
    ]).kind,
    "invalid",
  );
});

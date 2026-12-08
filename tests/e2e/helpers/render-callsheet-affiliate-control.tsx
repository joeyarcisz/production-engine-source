import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AffiliateControlView } from "../../../app/(platform-admin)/platform/callsheet-affiliates/AffiliateControlClient";
import { PlatformShell } from "../../../app/(platform-admin)/platform/layout";
import type { CallSheetAffiliateProgram } from "../../../lib/callsheet-affiliate-admin";

const fixture = JSON.parse(readFileSync(
  resolve(process.cwd(), "tests/platform/fixtures/callsheet-affiliate-admin.v2.json"),
  "utf8",
)) as { responses: { ledger: CallSheetAffiliateProgram } };

const program = structuredClone(fixture.responses.ledger);
const recovery = structuredClone(program.invitations[0]);
if (!recovery?.creator) throw new Error("affiliate render fixture needs one active creator");
recovery.id = "invitation-recovery";
recovery.ownerLabel = "Recovery Creator";
recovery.applicant = { ...recovery.applicant!, name: "Recovery Creator" };
recovery.creator = {
  ...recovery.creator,
  name: "Recovery Creator",
  earnings: {
    ...recovery.creator.earnings,
    availableCents: 0,
    reservedCents: 2100,
  },
  payout: {
    preview: null,
    latestTransfer: {
      id: "native-transfer-recovery",
      amountCents: 2100,
      currency: "USD",
      status: "SUBMITTING",
      approvedAt: "2026-08-31T00:06:00.000Z",
      transferredAt: null,
      failureCode: null,
    },
  },
};
recovery.actionBlockers = ["TRANSFER_RESERVED"];
program.invitations.push(recovery);

const markup = renderToStaticMarkup(
  createElement(
    PlatformShell,
    null,
    createElement(AffiliateControlView, {
      initialProgram: program,
      loadError: null,
      refreshPage: () => undefined,
    }),
  ),
);

process.stdout.write(markup);

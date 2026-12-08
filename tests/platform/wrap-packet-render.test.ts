/**
 * COMPONENT-LEVEL proof for the client-facing wrap packet.
 *
 * The sibling suite (money-wrap-display.test.ts) exercises lib/money and
 * lib/budget-import-line. That is necessary but NOT sufficient: the defect this
 * repo actually shipped was a component defining its own local formatDollars
 * with no `/100`, and a helper test cannot see that. Breaking the conversion
 * inside WrapPacketView.tsx leaves every helper test green.
 *
 * So this file renders the real component to HTML and asserts on the string a
 * client reads. It is deliberately written to FAIL if the conversion inside the
 * component is removed, reverted, or replaced by a new local formatter.
 *
 * WrapPacketView is pure and prop-driven, so no database is needed: the packet
 * below is the exact shape lib/wrap-packet.ts compiles.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import WrapPacketView from "../../components/admin/wrap/WrapPacketView";
import type { WrapPacketContent } from "../../lib/wrap-packet";

/** A packet whose every money field is a round, unmistakable cents value. */
function buildContent(
  overrides: Partial<WrapPacketContent> = {},
): WrapPacketContent {
  return {
    project: { id: "p1", title: "Brand Film", phase: "wrap" },
    finalActualStatus: {
      // $12,450.00 estimated, $13,022.70 actual, $572.70 over = 460 bps (4.6%).
      estimatedTotalCents: 1_245_000,
      actualTotalCents: 1_302_270,
      varianceTotalCents: 57_270,
      varianceBps: 460,
      departmentBreakdown: {},
      materialVarianceCount: 2,
    },
    approvedExtras: [],
    vendorInvoiceStatus: { total: 0, byState: {} as never },
    payrollCloseStatus: {
      state: "closed",
      closedAt: new Date("2026-03-02T00:00:00.000Z"),
      // $45,000.00
      totalPaidCents: 4_500_000,
    },
    missingDocumentation: [],
    collectionNotes: [
      {
        id: "n1",
        stage: "current",
        // $81,000.00
        amountOutstandingCents: 8_100_000,
        note: "Final balance scheduled after master approval.",
        followUpAt: new Date("2026-03-19T00:00:00.000Z"),
      },
    ],
    unresolvedRights: [],
    deliveryLog: [],
    archiveLocations: [],
    billingRecommendation: { ready: true, blockingCount: 0, warningCount: 0 },
    compiledAt: new Date("2026-03-01T00:00:00.000Z"),
    ...overrides,
  };
}

function renderPacket(content: WrapPacketContent, timeZone?: string): string {
  return renderToStaticMarkup(
    createElement(WrapPacketView, {
      packet: {
        contentJson: content,
        version: 1,
        compiledAt: content.compiledAt,
        compiledByUser: { name: "Producer" },
      },
      timeZone,
      // The component only reads contentJson/version/compiledAt off the row.
    } as never),
  );
}

describe("WrapPacketView renders the client's real dollars", () => {
  const html = renderPacket(buildContent());

  test("the estimated total is the stored cents divided by 100, once", () => {
    assert.match(
      html,
      /\$12,450\.00/,
      "estimated total is not the packet's dollars",
    );
  });

  test("actual and variance totals convert too", () => {
    assert.match(html, /\$13,022\.70/, "actual total did not convert");
    assert.match(html, /\$572\.70/, "variance total did not convert");
  });

  test("payroll total paid and collection outstanding convert", () => {
    assert.match(html, /\$45,000\.00/, "payroll total paid did not convert");
    assert.match(html, /\$81,000\.00/, "amount outstanding did not convert");
  });

  test("NO raw cents integer reaches the client-facing document", () => {
    // This is the assertion that actually kills the class. Each of these is the
    // exact string the un-divided formatter used to print.
    for (const raw of [
      "$1,245,000",
      "$1,302,270",
      "$57,270",
      "$4,500,000",
      "$8,100,000",
    ]) {
      assert.doesNotMatch(
        html,
        new RegExp(raw.replace(/[$.]/g, "\\$&")),
        `raw cents value ${raw} reached the client-facing wrap packet`,
      );
    }
  });

  test("a 4.6% overrun prints 4.6%, not the raw 460 basis points", () => {
    assert.match(html, /4\.6%/, "variance percent is not the real percent");
    assert.doesNotMatch(
      html,
      /460\.0%/,
      "raw basis points rendered as a percent",
    );
  });
});

describe("WrapPacketView edge values", () => {
  test("sub-dollar cents survive to the client, no truncation", () => {
    const html = renderPacket(
      buildContent({
        finalActualStatus: {
          estimatedTotalCents: 124_750, // $1,247.50
          actualTotalCents: 124_755, // $1,247.55
          varianceTotalCents: 5, // $0.05
          varianceBps: 4,
          departmentBreakdown: {},
          materialVarianceCount: 0,
        },
      }),
    );
    assert.match(html, /\$1,247\.50/, "trailing cent was truncated");
    assert.match(html, /\$0\.05/, "a five-cent variance did not render");
  });

  test("an under-budget project renders a negative variance, not a raw integer", () => {
    const html = renderPacket(
      buildContent({
        finalActualStatus: {
          estimatedTotalCents: 1_245_000,
          actualTotalCents: 1_190_000,
          varianceTotalCents: -55_000, // $550.00 under
          varianceBps: -442,
          departmentBreakdown: {},
          materialVarianceCount: 0,
        },
      }),
    );
    assert.match(html, /-\$550\.00/, "negative variance did not convert");
    assert.match(html, /-4\.4%/, "negative variance percent did not convert");
    assert.doesNotMatch(html, /\$55,000/, "raw cents reached the packet");
  });

  test("an absent payroll total reads as N/A, never $0.00", () => {
    const html = renderPacket(
      buildContent({
        payrollCloseStatus: {
          state: "open",
          closedAt: null,
          totalPaidCents: null,
        },
      }),
    );
    assert.doesNotMatch(
      html,
      /Total paid/,
      "an unrecorded payroll total should not render a money row at all",
    );
  });
});

describe("WrapPacketView prints its timestamps in the workspace's zone", () => {
  // 2026-09-26 9:30 PM in Chicago (CDT, UTC-5) is 2026-09-27 02:30 UTC.
  const LATE_EVENING = new Date("2026-09-27T02:30:00.000Z");

  test("compiled, closed, delivered and verified read as that Chicago evening", () => {
    const html = renderPacket(
      buildContent({
        compiledAt: LATE_EVENING,
        payrollCloseStatus: {
          state: "closed",
          closedAt: LATE_EVENING,
          totalPaidCents: 4_500_000,
        },
        deliveryLog: [
          {
            receiptId: "r1",
            deliverableTitle: "Hero :60",
            versionLabel: "v3",
            destination: "Client portal",
            deliveredAt: LATE_EVENING,
          },
        ],
        archiveLocations: [
          {
            id: "a1",
            kind: "drive",
            label: "Shuttle A",
            path: "/Volumes/Shuttle A/Brand Film",
            preserveSet: [],
            verifiedAt: LATE_EVENING,
          },
        ],
      }),
      "America/Chicago",
    );
    // Intl puts a narrow no-break space before PM on newer ICU builds.
    const text = html.replace(/\s/g, " ");
    assert.equal(
      text.split("Sep 26, 2026, 9:30 PM").length - 1,
      4,
      "every packet timestamp should read in the workspace's zone",
    );
    assert.doesNotMatch(text, /Sep 27, 2026/, "a timestamp printed the UTC day");
  });
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  deliverEstimateResponseNotifications,
  type EstimateResponseNotificationDependencies,
} from "../../lib/estimate-response-effects";
import type { EstimateResponseResult } from "../../lib/estimate-response";

const RESULT: EstimateResponseResult = {
  status: "COMMENTED",
  estimateId: "estimate-1",
  winningEstimateId: "estimate-1",
  scenarioKey: "B",
  projectId: null,
  projectCreated: false,
  idempotent: false,
  tenantId: "tenant-1",
  estimateNumber: "EST-101",
  title: "Product film",
  totalCents: 125_000,
  contactId: "contact-1",
  contactName: "Client Person",
  contactEmail: "client@example.invalid",
  message: "Please confirm the music allowance.",
};

test("each active owner receives an individual response notice and oversight stays BCC", async () => {
  const payloads: Array<Record<string, unknown>> = [];
  const failures: Array<{ context: Record<string, unknown>; error: unknown }> = [];
  const dependencies: EstimateResponseNotificationDependencies = {
    loadContext: async () => ({
      companyName: "Workspace One",
      from: "Workspace One <mail@example.invalid>",
      bcc: "oversight@example.invalid",
      owners: [
        { id: "membership-a", email: "owner-a@example.invalid" },
        { id: "membership-b", email: "owner-b@example.invalid" },
      ],
    }),
    send: async (payload) => {
      payloads.push(payload as unknown as Record<string, unknown>);
      return payload.to === "owner-a@example.invalid"
        ? { id: "mail-1", error: null, deliveryState: "accepted" }
        : { id: null, error: "provider rejected", deliveryState: "rejected" };
    },
    recordFailure: (context, error) => failures.push({ context, error }),
  };

  const report = await deliverEstimateResponseNotifications(RESULT, dependencies);

  assert.deepEqual(
    payloads.map(({ to, bcc }) => ({ to, bcc })),
    [
      {
        to: "owner-a@example.invalid",
        bcc: "oversight@example.invalid",
      },
      {
        to: "owner-b@example.invalid",
        bcc: "oversight@example.invalid",
      },
    ],
  );
  assert.deepEqual(report, {
    recipientCount: 2,
    acceptedCount: 1,
    failureCount: 1,
  });
  assert.equal(failures.length, 1);
  assert.equal(failures[0]?.context.ownerMembershipId, "membership-b");
  assert.equal(failures[0]?.context.deliveryState, "rejected");
});

test("a missing active owner is operator-visible without throwing", async () => {
  const failures: Array<Record<string, unknown>> = [];
  const report = await deliverEstimateResponseNotifications(RESULT, {
    loadContext: async () => ({
      companyName: "Workspace One",
      from: "Workspace One <mail@example.invalid>",
      bcc: null,
      owners: [],
    }),
    send: async () => {
      throw new Error("send must not be called");
    },
    recordFailure: (context) => failures.push(context),
  });

  assert.deepEqual(report, {
    recipientCount: 0,
    acceptedCount: 0,
    failureCount: 1,
  });
  assert.equal(failures[0]?.reason, "missing_active_owner_recipient");
});

test("an active owner without an email records a targeted failure", async () => {
  const recipients: string[] = [];
  const failures: Array<Record<string, unknown>> = [];
  const report = await deliverEstimateResponseNotifications(RESULT, {
    loadContext: async () => ({
      companyName: "Workspace One",
      from: "Workspace One <mail@example.invalid>",
      bcc: null,
      owners: [
        { id: "membership-missing", email: " " },
        { id: "membership-valid", email: "owner@example.invalid" },
      ],
    }),
    send: async (payload) => {
      recipients.push(...(Array.isArray(payload.to) ? payload.to : [payload.to]));
      return { id: "mail-1", error: null, deliveryState: "accepted" };
    },
    recordFailure: (context) => failures.push(context),
  });

  assert.deepEqual(recipients, ["owner@example.invalid"]);
  assert.deepEqual(report, {
    recipientCount: 2,
    acceptedCount: 1,
    failureCount: 1,
  });
  assert.equal(failures[0]?.ownerMembershipId, "membership-missing");
  assert.equal(failures[0]?.reason, "missing_owner_email");
  assert.equal(failures[0]?.deliveryState, "missing_recipient");
});

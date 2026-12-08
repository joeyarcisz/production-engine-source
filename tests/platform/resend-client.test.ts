import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  classifyResendResponse,
  emailDeliveryFailureStatus,
  isEmailAccepted,
  sendEmail,
} from "../../lib/resend-client";

const originalResendApiKey = process.env.RESEND_API_KEY;

afterEach(() => {
  if (originalResendApiKey === undefined) {
    delete process.env.RESEND_API_KEY;
  } else {
    process.env.RESEND_API_KEY = originalResendApiKey;
  }
});

test("missing provider configuration is an explicit unavailable result", async () => {
  delete process.env.RESEND_API_KEY;

  const result = await sendEmail(
    {
      from: "Production Engine <no-reply@example.com>",
      to: "producer@example.com",
      subject: "Test",
      text: "Test",
    },
    { route: "test:missing-provider" },
  );

  assert.equal(result.deliveryState, "unavailable");
  assert.equal(result.id, null);
  assert.match(result.error ?? "", /not configured/i);
  assert.equal(isEmailAccepted(result), false);
  assert.equal(emailDeliveryFailureStatus(result), 503);
});

test("provider rejection is not accepted", () => {
  const result = classifyResendResponse({
    data: null,
    error: { message: "suppressed recipient" },
  });

  assert.equal(result.deliveryState, "rejected");
  assert.equal(result.id, null);
  assert.equal(result.error, "suppressed recipient");
  assert.equal(isEmailAccepted(result), false);
  assert.equal(emailDeliveryFailureStatus(result), 502);
});

test("a success-shaped provider response without an id is unconfirmed", () => {
  const result = classifyResendResponse({ data: null, error: null });

  assert.equal(result.deliveryState, "unconfirmed");
  assert.equal(result.id, null);
  assert.match(result.error ?? "", /acceptance id/i);
  assert.equal(isEmailAccepted(result), false);
  assert.equal(emailDeliveryFailureStatus(result), 502);
});

test("only a provider acceptance id is accepted", () => {
  const result = classifyResendResponse({
    data: { id: "email_accepted_123" },
    error: null,
  });

  assert.equal(result.deliveryState, "accepted");
  assert.equal(result.id, "email_accepted_123");
  assert.equal(result.error, null);
  assert.equal(isEmailAccepted(result), true);
});

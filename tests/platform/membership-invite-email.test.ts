/**
 * An invitation is mailed to the person being invited, and the owner is told
 * the truth about whether it went.
 *
 * Creating an invitation only minted a link for the owner to copy. The link is
 * still shown, because the mail can fail, so the risk this file guards is the
 * opposite of a missing email: an owner told "emailed" for a message the
 * provider never accepted would never think to pass the link on themselves,
 * and the teammate would wait on an inbox that stays empty.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  buildMembershipInviteEmail,
  inviteAccessSentence,
  membershipInviteUrl,
  sendMembershipInviteEmail,
} from "../../lib/membership-invite-notice";
import type { SendEmailResult } from "../../lib/resend-client";
import { PLATFORM_REPLY_TO_EMAIL } from "../../lib/platform/mail";

const read = (path: string) => readFileSync(path, "utf8");
const ROUTE = "app/api/system/invites/route.ts";

function sender(result: SendEmailResult) {
  const calls: Array<Record<string, unknown>> = [];
  const send = async (payload: Record<string, unknown>) => {
    calls.push(payload);
    return result;
  };
  return { calls, send: send as never };
}

test("the mailed link is the production origin, never a preview host", () => {
  const url = membershipInviteUrl("a-token");
  assert.equal(url, "https://production-engine.com/join/a-token");
});

test("the access sentence says what the role actually holds", () => {
  // An admin holds every section by role and has nothing stored. Reading the
  // empty list as "no access" would be the opposite of the truth.
  assert.equal(inviteAccessSentence("ADMIN", []), "You are joining as Admin.");
  assert.equal(
    inviteAccessSentence("MEMBER", ["crew"]),
    "You are joining as Member, with access to Crew roster.",
  );
  assert.equal(
    inviteAccessSentence("MEMBER", ["crew", "documents"]),
    "You are joining as Member, with access to Crew roster and Paperwork.",
  );
});

test("the email carries the link, the workspace and who invited them", () => {
  const mail = buildMembershipInviteEmail({
    workspaceName: "Probe Films",
    invitedByName: "Dana",
    role: "MEMBER",
    sections: ["crew"],
    token: "tok-123",
  });
  assert.equal(mail.subject, "Join Probe Films on Production Engine");
  assert.match(mail.html, /Dana invited you to join Probe Films/);
  // The raw link is in the body as well as the button, so a client that
  // strips the anchor still leaves the teammate something to paste.
  assert.ok(mail.html.includes(mail.url));
  assert.ok(mail.text.includes(mail.url));
  assert.match(mail.text, /works once/);
});

test("a workspace name cannot inject markup into the email", () => {
  const mail = buildMembershipInviteEmail({
    workspaceName: '<img src=x onerror="alert(1)">',
    invitedByName: null,
    role: "MEMBER",
    sections: [],
    token: "tok-123",
  });
  assert.doesNotMatch(mail.html, /<img/);
  assert.match(mail.html, /&lt;img/);
});

test("a send the provider accepted reports accepted", async () => {
  const { calls, send } = sender({ id: "msg_1", error: null, deliveryState: "accepted" });
  const outcome = await sendMembershipInviteEmail(
    {
      to: "mate@example.com",
      workspaceName: "Probe Films",
      invitedByName: "Dana",
      role: "MEMBER",
      sections: ["crew"],
      token: "tok-123",
    },
    { send },
  );
  assert.equal(outcome.accepted, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, "mate@example.com");
  // Read the constant, not a copy of its value: PE_MAIL_REPLY_TO overrides it.
  assert.equal(calls[0].replyTo, PLATFORM_REPLY_TO_EMAIL);
});

test("a send the provider did not accept reports NOT accepted", async () => {
  // The whole point of the flag. A hopeful true here is what leaves a
  // teammate waiting on mail that never comes.
  // Every state that is not "accepted", including the quiet one: the provider
  // answered without an acceptance id, so nothing confirms the message exists.
  const refusals: SendEmailResult[] = [
    { id: null, error: "Email service not configured", deliveryState: "unavailable" },
    { id: null, error: "Email provider rejected the message", deliveryState: "rejected" },
    { id: null, error: "Email provider did not return an acceptance id", deliveryState: "unconfirmed" },
    { id: null, error: "send failed", deliveryState: "failed" },
  ];
  for (const result of refusals) {
    const { send } = sender(result);
    const outcome = await sendMembershipInviteEmail(
      {
        to: "mate@example.com",
        workspaceName: "Probe Films",
        invitedByName: null,
        role: "MEMBER",
        sections: [],
        token: "tok-123",
      },
      { send },
    );
    assert.equal(outcome.accepted, false, `${result.deliveryState} must not report accepted`);
  }
});

test("the route mails after the transaction, and a refusal keeps the invitation", () => {
  const route = read(ROUTE);
  const commit = route.indexOf("{ isolationLevel: \"Serializable\" }");
  const send = route.indexOf("sendMembershipInviteEmail(");
  // Inside the block, a serialization retry would replay the send and mail
  // the same invitation twice.
  assert.ok(commit > 0 && send > commit, "the invitation email is sent inside the transaction");
  // The send is reported, never thrown: the row is written and the copied
  // link works, so a mail failure must not fail the request.
  assert.match(route, /\}\)\.catch\(\(error\) => \{[\s\S]*?accepted: false/);
  assert.match(route, /emailSent: notice\.accepted/);
});

test("the owner's screen repeats what the route reported, not that a send was tried", () => {
  const ui = read("components/system/UsersManager.tsx");
  assert.match(ui, /emailSent: body\.emailSent === true/);
  assert.match(ui, /body\.emailSent === true\s*\?\s*`Invitation emailed to/);
  assert.match(ui, /could not be sent, so send this link yourself/);
  // The copy link is the fallback that failure depends on, so it stays.
  assert.match(ui, /Copy invitation link/);
});

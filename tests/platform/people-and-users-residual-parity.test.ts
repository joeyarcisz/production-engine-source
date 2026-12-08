import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("person detail restores the donor QuickBooks profile action", () => {
  const header = read(
    "app/app/people/[id]/sections/PersonDetailHeader.tsx",
  );
  const action = read("app/app/people/[id]/PushToQbAction.tsx");
  const route = read("app/api/people/[id]/push-to-qb/route.ts");
  const sync = read("lib/quickbooks-sync.ts");

  assert.match(header, /PushToQbAction/);
  assert.match(header, /projections\.crewMembers > 0/);
  assert.match(action, /Send to QuickBooks/);
  assert.match(action, /\/api\/people\/\$\{personId\}\/push-to-qb/);
  assert.match(route, /withTenantRoute/);
  assert.match(route, /pushCrewVendorProfile/);
  assert.match(route, /tenantId: auth\.tenantId/);
  assert.match(sync, /requireTenant\(\)\.tenantId/);
  assert.match(sync, /sparse: true/);
  assert.match(sync, /qBSyncLog\.create/);
});

test("person detail loader restores project files, messages, and locked work", () => {
  const loader = read("lib/people/detail-loader.ts");

  for (const marker of [
    "projectFiles",
    "findProposalSourceFile",
    "messages:",
    "projectCasts",
    "prisma.booking.findMany",
    "lockedEngagements.push",
    "proposalHref",
  ]) {
    assert.match(loader, new RegExp(marker));
  }
  assert.match(loader, /\/app\/production\/projects\/\$\{proj\.id\}\/proposal/);
  assert.doesNotMatch(loader, /sales-comms surfaces/);
});

test("System Users provides a complete seat and access workflow", () => {
  const page = read("app/app/system/users/page.tsx");
  const manager = read("components/system/UsersManager.tsx");
  const styles = read("components/system/UsersManager.module.css");
  const usersRoute = read("app/api/system/users/route.ts");

  assert.match(page, /return <UsersManager \/>/);
  assert.match(manager, /AdminPaperPage/);
  assert.match(manager, /AdminPaperHeader/);
  assert.match(manager, /title="Workspace Access"/);
  assert.match(manager, /Operator seats/);
  assert.match(manager, /Invite a member/);
  assert.match(manager, /Create invitation link/);
  assert.match(manager, /\/api\/system\/invites/);
  assert.match(manager, /copyText\(generatedInvite\.link\)/);
  assert.match(manager, /Copy invitation link/);
  assert.match(manager, /status:\s*MembershipStatus/);
  assert.match(manager, /Suspended: sign-in blocked/);
  assert.match(manager, /isLastActiveOwner/);
  assert.match(manager, /Last active owner/);
  assert.match(manager, /Workspace access unavailable/);
  assert.match(manager, /Pending invitations reserve a seat/);
  assert.match(manager, /href="\/app\/settings"/);
  assert.match(usersRoute, /isCurrentUser: membership\.clerkUserId === auth\.id/);
  assert.match(styles, /\.workspaceGrid/);
  assert.match(styles, /\.membersTable/);
  assert.match(styles, /@media \(max-width: 720px\)/);
  assert.match(styles, /prefers-reduced-motion/);
  assert.doesNotMatch(manager, /Create User|Update User|Copy once:/);
  assert.doesNotMatch(page, /text-zinc-/);
});

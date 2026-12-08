#!/usr/bin/env tsx
/**
 * check:sections: fails the build when a page or route lands on a URL that
 * lib/section-permissions.ts does not classify.
 *
 * The two authority gates are central (app/app/layout.tsx for pages,
 * lib/route-tenant.ts for routes), so a new file is gated the moment it
 * exists. What it can still do is land on an UNCLASSIFIED URL, where the gate
 * denies everyone by default: safe, but silent, and a section nobody can open
 * reads as a bug rather than a decision. This check makes the author write the
 * classification down instead.
 *
 * It also reports table entries that match no file, which is how a prefix
 * quietly stops protecting the tree it was written for after a rename, and
 * routes whose hand-written requireSection() names a different section than
 * their URL resolves to, which is how one surface ends up with a page and an
 * API that need different grants.
 *
 * TypeScript rather than the .mjs the other checks use, so it imports the real
 * section tables instead of keeping a JavaScript copy that could drift.
 *
 * Run through `npm run check`, so CI enforces it on every pull request.
 */
import { scanSectionGuard } from "../lib/section-guard-scan";
import { scanAdminGuard } from "../lib/admin-guard-scan";
import { scanPageFetches } from "../lib/page-fetch-scan";

const report = scanSectionGuard(process.cwd());
const admin = scanAdminGuard(process.cwd());
const pages = scanPageFetches(process.cwd());
let failed = false;

if (report.unclassified.length > 0) {
  failed = true;
  for (const finding of report.unclassified) {
    console.error(`${finding.file}  ${finding.message}`);
  }
  console.error(
    `check:sections ✗ ${report.unclassified.length} unclassified URL(s)`,
  );
}

if (report.unenforced.length > 0) {
  failed = true;
  for (const finding of report.unenforced) {
    console.error(`${finding.file}  ${finding.message}`);
  }
  console.error(
    `check:sections ✗ ${report.unenforced.length} gated route(s) with no enforcement seam`,
  );
}

if (admin.undeclared.length > 0) {
  failed = true;
  for (const finding of admin.undeclared) {
    console.error(`${finding.file}  ${finding.message}`);
  }
  console.error(
    `check:sections ✗ ${admin.undeclared.length} role-guarded handler(s) missing from ADMIN_PATHS`,
  );
}

if (admin.mismatched.length > 0) {
  failed = true;
  for (const finding of admin.mismatched) {
    console.error(`${finding.file}  ${finding.message}`);
  }
  console.error(
    `check:sections ✗ ${admin.mismatched.length} handler(s) whose ADMIN_PATHS level is wrong`,
  );
}

if (admin.unenforced.length > 0) {
  failed = true;
  for (const finding of admin.unenforced) {
    console.error(`${finding.file}  ${finding.message}`);
  }
  console.error(
    `check:sections ✗ ${admin.unenforced.length} ADMIN_PATHS requirement(s) with no role guard`,
  );
}

if (admin.stale.length > 0) {
  failed = true;
  for (const entry of admin.stale) {
    console.error(
      `lib/section-permissions.ts  "${entry.prefix}" (ADMIN_PATHS) matches no ` +
        `page or route. Remove it, or fix the prefix it was meant to cover.`,
    );
  }
  console.error(`check:sections ✗ ${admin.stale.length} stale ADMIN_PATHS entr(ies)`);
}

if (pages.refused.length > 0) {
  failed = true;
  for (const finding of pages.refused) {
    console.error(`${finding.file}  ${finding.message}`);
  }
  console.error(
    `check:sections ✗ ${pages.refused.length} page call(s) their own section cannot make`,
  );
}

if (pages.stale.length > 0) {
  failed = true;
  for (const entry of pages.stale) {
    console.error(
      `lib/section-permissions.ts  "${entry.prefix}" (SHARED_PATHS) grants ` +
        `${entry.sections.join(", ")} a route no page of theirs calls any more. ` +
        `Remove it. A grant that outlives its caller is a permission nobody ` +
        `can account for.`,
    );
  }
  console.error(`check:sections ✗ ${pages.stale.length} stale SHARED_PATHS entr(ies)`);
}

if (report.misdeclared.length > 0) {
  failed = true;
  for (const finding of report.misdeclared) {
    console.error(`${finding.file}  ${finding.message}`);
  }
  console.error(
    `check:sections ✗ ${report.misdeclared.length} route(s) declaring a section ` +
      `their URL does not resolve to`,
  );
}

if (report.staleEntries.length > 0) {
  failed = true;
  for (const entry of report.staleEntries) {
    console.error(
      `lib/section-permissions.ts  "${entry.prefix}" (${entry.table.toUpperCase()}_PATHS) ` +
        `matches no page or route. Remove it, or fix the prefix it was meant to cover.`,
    );
  }
  console.error(
    `check:sections ✗ ${report.staleEntries.length} stale path entr(ies)`,
  );
}

if (report.duplicateEntries.length > 0) {
  failed = true;
  for (const entry of report.duplicateEntries) {
    const where = entry.tables
      .map((table, i) =>
        entry.sections[i]
          ? `${table.toUpperCase()}_PATHS as "${entry.sections[i]}"`
          : `${table.toUpperCase()}_PATHS`,
      )
      .join(", ");
    console.error(
      `lib/section-permissions.ts  "${entry.prefix}" is listed ${entry.tables.length} ` +
        `times (${where}). Keep one. Two branches classifying the same new route ` +
        `merge without a conflict, and if the entries ever disagree the losing ` +
        `section is silently never enforced.`,
    );
  }
  console.error(
    `check:sections ✗ ${report.duplicateEntries.length} duplicated path entr(ies)`,
  );
}

if (failed) process.exit(1);

const owners = admin.guarded.filter((entry) => entry.level === "owner").length;
console.log(
  `check:sections ✓ ${report.urls.length} page and route URLs classified and ` +
    `enforced; ${admin.guarded.length - owners} handler(s) require a workspace ` +
    `admin and ${owners} require the owner, matching ADMIN_PATHS exactly; ` +
    `${pages.calls.length} page call(s) reach a route their section can make`,
);

/**
 * Runtime tenant shell layout (phase 2, native-session auth since 2026-07-09).
 * Resolves the session's tenant, loads branding, and frames every app/app/*
 * child in the shell. With no valid session (or a tenant not yet provisioned)
 * it passes {children} through untouched so the child page renders its own
 * full-page fallback (the middleware normally redirects to /sign-in first).
 *
 * This is also the SECTION GATE for every page under /app. It works because
 * `children` is a React element that has not been rendered yet: when this
 * component calls notFound() it throws before returning, so React never walks
 * into the child and the page function never runs. Nothing it would have
 * queried is executed, and nothing it would have rendered reaches the client.
 *
 * Gating here rather than in each page is deliberate. One seam covers all 191
 * pages, a new page inherits the gate by existing, and no page can lose the
 * check in a refactor. The classification itself lives in
 * lib/section-permissions.ts and is enforced by
 * scripts/check-section-permissions.mjs, so a page in an unclassified URL
 * fails the build instead of silently landing outside the gate.
 *
 * notFound() rather than a 403 page: the shell's own 404 is what a member sees
 * for a section they were never given, which is also what they would see for a
 * URL that does not exist. There is no separate "forbidden" screen to probe.
 */
import { SITE_URL } from "@/lib/seo";
import { isFoundingTenant } from "@/lib/billing/founding";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getPageTenant } from "@/lib/app-auth";
import { getTenantShell } from "@/lib/tenant-branding";
import { AppShell } from "@/components/app/AppShell";
import {
  TRIAL_IMPORT_HREF,
  TrialNotice,
} from "@/components/app/TrialNotice";
import { ProductAnalytics } from "@/components/app/ProductAnalytics";
import { RevealInvalidField } from "@/components/app/RevealInvalidField";
import { OnboardingBubble } from "@/components/onboarding/OnboardingBubble";
import { NextStepLine } from "@/components/onboarding/NextStepLine";
import { getFirstRunNextStep } from "@/lib/onboarding";
import { logError } from "@/lib/logger";
import { withTenant } from "@/lib/tenant-context";
import { ONBOARDING_WALKTHROUGHS } from "@/lib/onboarding-videos";
import { getSession } from "@/lib/app-auth";
import { trialDaysLeft } from "@/lib/billing/trial";
import { isPlatformOwner } from "@/lib/platform/access";
import { PATHNAME_HEADER } from "@/proxy";
import {
  decidePathAccess,
  roleHoldsAllSections,
} from "@/lib/section-permissions";

export const dynamic = "force-dynamic";

/**
 * Stops the marketing tagline from being the browser-tab title of the product.
 *
 * The root layout (app/layout.tsx) sets a plain string title,
 * "Production Engine | The production OS for shops that ship". A plain string
 * is inherited verbatim by every descendant that does not export its own
 * metadata, and no layout under /app did. So a signed-in producer with six tabs
 * open saw six identical tabs, each selling them a product they had already
 * bought. `title` is the wrong field to carry a positioning line for an
 * authenticated surface, and this is the one file that can correct it for all
 * of /app without touching the marketing pages that legitimately want it.
 *
 * `template: "%s"` is a deliberate pass-through, not an oversight. Twenty-three
 * pages under /app already set titles that spell out the suffix themselves
 * ("Clients · Production Engine"). A conventional "%s · Production Engine"
 * template would render those as "Clients · Production Engine · Production
 * Engine". Pass-through leaves every existing page title exactly as its author
 * wrote it and only changes the pages that had no title at all.
 *
 * Known limit: `default` is static because a layout is never handed its URL, so
 * pages without their own metadata now read "Workspace" rather than their own
 * name. That is a worse title than each page deserves and a better one than an
 * advertisement. Giving the remaining pages real titles is per-page work in
 * files this change does not own.
 */
export const metadata: Metadata = {
  title: {
    default: "Workspace · Production Engine",
    template: "%s",
  },
};

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const page = await getPageTenant();
  if (!page) return <>{children}</>;

  const sections = page.ctx.sections ?? [];

  // Both halves of the question, in the shape `decidePathAccess` answers it.
  // Hoisted because two things below ask it now: the gate that decides
  // whether this page renders at all, and the trial banner that decides
  // whether to offer a link to a DIFFERENT page. One value, so the banner
  // cannot be reasoning about an authority the gate did not.
  const authority = { role: page.ctx.role, sections };

  // AUTHORITY GATE, above everything the page would render.
  //
  // A layout is never handed its URL, so the path comes from the header the
  // middleware stamps on the request (proxy.ts). If it is missing we cannot
  // classify the path, so we deny. The one exception costs nothing: OWNER and
  // ADMIN hold every section, so allowing them without a path is identical to
  // the answer any classified path would have produced.
  //
  // That last sentence is a claim about the tables, and one of them can now
  // state a requirement an admin does NOT meet (ADMIN_PATHS `level: "owner"`).
  // No PAGE states one, and tests/platform/section-permissions.ts fails if a
  // page ever does, which is what keeps this skip exactly true rather than
  // nearly true. The route seam has no such luxury and asks holdsWorkspaceOwner.
  if (!roleHoldsAllSections(page.ctx.role)) {
    const pathname = (await headers()).get(PATHNAME_HEADER);
    if (
      !pathname ||
      !decidePathAccess(pathname, authority).allow
    ) {
      notFound();
    }
  }

  const shell = await getTenantShell(page.ctx.tenantId);
  if (!shell) return <>{children}</>;

  // Platform-owner surfaces (observability, timeline) are enforced by
  // requirePlatformOwner() on the pages themselves. This only decides whether
  // to show the links, so they stop being unreachable by omission.
  const session = await getSession().catch(() => null);
  const platformOwner = isPlatformOwner(session?.uid);

  // The first-run next step, or null for every workspace past its first real
  // project. A failure here costs a hint line, never the page: the shell must
  // render for a producer even when the onboarding read cannot, and the error
  // is logged rather than lost.
  const firstRunStep = await withTenant(page.ctx, () => getFirstRunNextStep()).catch(
    (error: unknown) => {
      logError({ route: "app/layout first-run next step" }, error);
      return null;
    },
  );

  return (
    <AppShell
      branding={shell.branding}
      userName={page.userName}
      /* RAW, not lowercased. The shell used to hand down a display copy, and
         the sidebar now decides visibility with this value: `holdsWorkspaceAdmin`
         compares against the persisted enum, so "owner" is not an owner and an
         owner would silently lose every admin row in their own menu. The two
         places that print it lowercase it themselves. */
      role={page.ctx.role ?? "MEMBER"}
      platformOwner={platformOwner}
      sections={sections}
    >
      {/* Renders nothing for a paid workspace, so the shell is unchanged for
          every existing customer. Passed as a child rather than a new AppShell
          prop to keep the shared shell's contract untouched.

          The clock is read HERE and nowhere else. TrialNotice takes the count
          as a prop on purpose: the shell has to render identically for the
          same inputs, and `new Date()` inside a component makes that false.
          This layout is `force-dynamic` and already runs per request, so it is
          the right place to turn a stored date into a number.

          Both inputs are already paid for. The trial end date rides on the
          tenant read getPageTenant() performs (lib/app-auth.ts); the workspace
          zone rides on the read getTenantShell() performs three lines up,
          which has always loaded the whole TenantConfig row. The count is
          calendar days in that zone, so it agrees with the end DATE printed in
          workspace settings and on the arrival screen instead of drifting a
          day from it.

          Still one line, still the same muted register, no colour that
          escalates as the trial runs down and nothing that ticks. It states a
          number the way the settings card states a date. */}
      {/* Beta analytics identity. Renders nothing; hands PostHog the member
          and workspace the server already resolved so replays and events in
          the signed-in product are attributed to a real account. The client
          itself was initialised by instrumentation-client.ts on page load. */}
      <ProductAnalytics
        userId={page.ctx.userId ?? page.email}
        email={page.email}
        userName={page.userName}
        role={page.ctx.role ?? "MEMBER"}
        tenantId={page.ctx.tenantId}
        tenantSlug={shell.identity.slug}
        tenantName={shell.identity.name}
        tenantStatus={page.ctx.status}
        planTier={shell.identity.planTier}
      />
      <TrialNotice
        status={page.ctx.status}
        daysLeft={trialDaysLeft(page.ctx.trialEndsAt, new Date(), shell.timeZone)}
        canSubscribe={page.ctx.role === "OWNER"}
        referralHref={`${SITE_URL}/signup?ref=${encodeURIComponent(shell.identity.slug)}`}
        founding={
          page.ctx.status === "TRIALING" && page.ctx.tenantCreatedAt
            ? await isFoundingTenant({
                createdAt: page.ctx.tenantCreatedAt,
                trialEndsAt: page.ctx.trialEndsAt ?? null,
              }).catch(() => false)
            : false
        }
        /* Asked of the SAME predicate that 404s the destination, rather than
           of the `system` section alone. The importers need the section and
           the workspace-admin role, so a member granted `system` would still
           have met the bare 404 the gate above throws, which is the failure
           this prop exists to stop, not a narrower version of it. */
        canImport={decidePathAccess(TRIAL_IMPORT_HREF, authority).allow}
      />
      {/* Renders nothing. Long forms fold into <details> sections, and a
          required field inside a closed one blocks the submit with nothing on
          screen to explain it. One capture-phase listener here covers every
          form under /app, including ones not written yet. */}
      <RevealInvalidField />
      {/* One in-flow line naming this workspace's next step, only while it is
          on its way to its first project. Keyed off the server's answer, so an
          established workspace mounts nothing and fetches nothing. */}
      {firstRunStep ? <NextStepLine initialAction={firstRunStep} /> : null}
      {/* Corner walkthrough launcher. Asked of the same path gate as the page
          itself, so a member is never offered a video for a screen that 404s. */}
      <OnboardingBubble
        allowedIds={ONBOARDING_WALKTHROUGHS.filter(
          (w) => decidePathAccess(w.href, authority).allow,
        ).map((w) => w.id)}
      />
      {children}
    </AppShell>
  );
}

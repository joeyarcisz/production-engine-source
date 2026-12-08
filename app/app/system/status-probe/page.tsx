/**
 * Status-honesty probe. OFF unless PE_STATUS_PROBE=1, and 404 otherwise, so it
 * does not exist on any deployed environment.
 *
 * It exists because the property under test cannot be observed any other way.
 * "An authenticated page that throws must not answer 200" is a property of the
 * TRANSPORT, not of any rendered markup, so proving it needs a route that
 * really throws inside the authenticated tree. Every real route either
 * succeeds or notFound()s; none of them can be made to fail on demand without
 * corrupting tenant data.
 *
 * tests/e2e/authenticated-status-codes.spec.ts drives the three modes and
 * asserts the status code each one must produce.
 */
import { Suspense } from "react";
import { notFound } from "next/navigation";

export const metadata = { title: "Status probe · Production Engine" };

export const dynamic = "force-dynamic";

function enabled(): boolean {
  return process.env.PE_STATUS_PROBE === "1";
}

/** Stands in for the slow, purely-presentational section of a real page. */
async function BelowBoundary({ mode }: { mode: string }) {
  await new Promise((resolve) => setTimeout(resolve, 10));
  if (mode === "suspense-throw-below") {
    throw new Error("status-probe: deliberate failure BELOW the boundary");
  }
  return <div data-testid="status-probe-streamed">streamed</div>;
}

export default async function StatusProbePage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  if (!enabled()) notFound();
  const { mode } = await searchParams;

  if (mode === "throw") {
    // A deliberate server render failure, standing in for the class of bug
    // that once dropped the QuickBooks and Billing sections of /app/settings
    // while the response still claimed 200.
    throw new Error("status-probe: deliberate server render failure");
  }
  if (mode === "notfound") notFound();

  // The in-page <Suspense> shape that /app/settings and /app/financials now
  // use. Unlike a route-level loading.tsx, the boundary sits INSIDE the page,
  // so everything awaited before it still decides the status.
  // tests/e2e/in-page-suspense-status.spec.ts drives these three modes.
  if (mode?.startsWith("suspense-")) {
    if (mode === "suspense-throw-above") {
      throw new Error("status-probe: deliberate failure ABOVE the boundary");
    }
    if (mode === "suspense-notfound-above") notFound();
    return (
      <div data-testid="status-probe-shell">
        shell
        <Suspense fallback={<div data-testid="status-probe-fallback">loading</div>}>
          <BelowBoundary mode={mode} />
        </Suspense>
      </div>
    );
  }

  return <div data-testid="status-probe-ok">status probe ok</div>;
}

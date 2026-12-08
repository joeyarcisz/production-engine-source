/**
 * GLM's weekly crew-site liveness sweep, adapted only to run inside each
 * Production Engine workspace. The source behavior (selection, HEAD checks,
 * status classification, note format, and weekly cadence) stays intact.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logError, logWarn } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";

const ROUTE = "GET /api/cron/crew-liveness";
export const CREW_LIVENESS_BATCH_SIZE = 80;
const CONCURRENCY = 12;
const FETCH_TIMEOUT_MS = 8_000;

type CrewLivenessStatus = "live" | "dead" | "redirect" | "error";

interface CrewLivenessCheck {
  status: CrewLivenessStatus;
  httpStatus?: number;
  finalUrl?: string;
  note?: string;
}

interface CrewLivenessResult extends CrewLivenessCheck {
  id: string;
  name: string;
  website: string;
}

export interface CrewLivenessSweepResult {
  tenants: number;
  checked: number;
  dead: number;
  redirects: number;
  live: number;
  errors: number;
  failed: number;
  batchSize: number;
  deadSamples: Array<{ name: string; website: string; httpStatus?: number }>;
}

export interface CrewLivenessSweepOptions {
  now: Date;
  fetcher?: typeof fetch;
}

/** Preserve GLM's HTTP-status and redirect interpretation exactly. */
export function classifyCrewLivenessResponse({
  requestedUrl,
  finalUrl,
  status,
}: {
  requestedUrl: string;
  finalUrl: string;
  status: number;
}): CrewLivenessCheck {
  if (status >= 200 && status < 300) {
    return finalUrl !== requestedUrl && !finalUrl.startsWith(requestedUrl)
      ? { status: "redirect", httpStatus: status, finalUrl }
      : { status: "live", httpStatus: status, finalUrl };
  }
  if (status === 403 || status === 405) {
    return { status: "live", httpStatus: status, note: "HEAD rejected, assumed live" };
  }
  if (status >= 400 && status < 600) return { status: "dead", httpStatus: status };
  return { status: "error", httpStatus: status };
}

async function checkCrewSite(url: string, fetcher: typeof fetch): Promise<CrewLivenessCheck> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetcher(url, {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal,
      headers: { "User-Agent": "Production-Engine-Crew-Liveness/1.0" },
    });
    return classifyCrewLivenessResponse({
      requestedUrl: url,
      finalUrl: response.url,
      status: response.status,
    });
  } catch (error) {
    const err = error as Error;
    return { status: "error", note: err.name === "AbortError" ? "timeout" : err.message };
  } finally {
    clearTimeout(timer);
  }
}

async function sweepCurrentTenant({ now, fetcher }: Required<CrewLivenessSweepOptions>) {
  const candidates = await prisma.crewMember.findMany({
    where: {
      deletedAt: null,
      website: { not: null },
      priorityTier: { in: ["A", "B"] },
    },
    orderBy: [{ lastVerifiedAt: "asc" }, { priorityTier: "asc" }],
    take: CREW_LIVENESS_BATCH_SIZE,
    select: { id: true, name: true, website: true },
  });

  const results: CrewLivenessResult[] = [];
  const withSites = candidates.filter(
    (candidate): candidate is typeof candidate & { website: string } => Boolean(candidate.website),
  );
  for (let index = 0; index < withSites.length; index += CONCURRENCY) {
    const settled = await Promise.allSettled(
      withSites.slice(index, index + CONCURRENCY).map(async (crew) => ({
        id: crew.id,
        name: crew.name,
        website: crew.website,
        ...(await checkCrewSite(crew.website, fetcher)),
      })),
    );
    for (const result of settled) {
      if (result.status === "fulfilled") results.push(result.value);
    }
  }

  if (results.length > 0) {
    await prisma.crewMember.updateMany({
      where: { id: { in: results.map((result) => result.id) } },
      data: { lastVerifiedAt: now },
    });
  }

  const drift = results.filter(
    (result) => result.status === "dead" || result.status === "redirect",
  );
  if (drift.length > 0) {
    const existingNotes = await prisma.crewMember.findMany({
      where: { id: { in: drift.map((result) => result.id) } },
      select: { id: true, notes: true },
    });
    const notesById = new Map(existingNotes.map((note) => [note.id, note.notes]));
    const dateStamp = now.toISOString().slice(0, 10);
    await prisma.$transaction(
      drift.map((result) => {
        const prefix = notesById.get(result.id) ? `${notesById.get(result.id)}\n` : "";
        const line =
          result.status === "dead"
            ? `[liveness ${dateStamp}] site dead (HTTP ${result.httpStatus ?? "?"})`
            : `[liveness ${dateStamp}] redirect to ${result.finalUrl}`;
        return prisma.crewMember.update({
          where: { id: result.id },
          data: { notes: prefix + line },
        });
      }),
    );
  }

  return results;
}

/** Run the source sweep in every writable workspace without sharing crew data. */
export async function runCrewLivenessSweep({
  now,
  fetcher = fetch,
}: CrewLivenessSweepOptions): Promise<CrewLivenessSweepResult> {
  const tenants = await prisma.tenant.findMany({
    where: EXCLUDING_BASELINE_TENANT,
    select: { id: true },
  });
  const allResults: CrewLivenessResult[] = [];
  let failed = 0;

  for (const tenant of tenants) {
    try {
      allResults.push(
        ...(await withTenant({ tenantId: tenant.id, writable: true }, () =>
          sweepCurrentTenant({ now, fetcher }),
        )),
      );
    } catch (error) {
      failed++;
      logError({ route: ROUTE, tenantId: tenant.id }, error as Error);
    }
  }

  const dead = allResults.filter((result) => result.status === "dead");
  const redirects = allResults.filter((result) => result.status === "redirect");
  if (dead.length > 0) {
    logWarn(
      {
        route: ROUTE,
        deadCount: dead.length,
        checkedCount: allResults.length,
        deadNames: dead.slice(0, 10).map((result) => `${result.name} <${result.website}>`),
      },
      `${dead.length} dead crew websites found in liveness sweep`,
    );
  }

  return {
    tenants: tenants.length,
    checked: allResults.length,
    dead: dead.length,
    redirects: redirects.length,
    live: allResults.filter((result) => result.status === "live").length,
    errors: allResults.filter((result) => result.status === "error").length,
    failed,
    batchSize: CREW_LIVENESS_BATCH_SIZE,
    deadSamples: dead.slice(0, 5).map((result) => ({
      name: result.name,
      website: result.website,
      httpStatus: result.httpStatus,
    })),
  };
}

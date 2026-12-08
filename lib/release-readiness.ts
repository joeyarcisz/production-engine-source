import type {
  VersionVariant,
  QCPass,
  LegalCopyVariant,
  TrafficPackage,
} from "@prisma/client";

/**
 * Release readiness per KB "Release readiness grid" template (KB line 1262).
 *
 * A version is release-safe when ALL of:
 *  - runtime, ratio, destination spec confirmed
 *  - legal text / disclaimers / caption state complete
 *  - loudness + audio compliance (v1: expressed via QCPass.checklist)
 *  - file naming follows the KB architecture
 *  - final QC watch-through passed
 *  - finish-safe vs release-safe status explicit
 *  - delivery log entry when applicable
 */
export interface ReleaseReadinessInput {
  version: Pick<
    VersionVariant,
    | "id"
    | "status"
    | "rightsState"
    | "legalState"
    | "fileName"
    | "runtimeSeconds"
    | "aspectRatio"
    | "language"
    | "deliveryLane"
  >;
  qcPasses: Array<
    Pick<QCPass, "round" | "result" | "waivedReason" | "completedAt">
  >;
  legalCopies: Array<Pick<LegalCopyVariant, "approvedAt">>;
  trafficPackages: Array<Pick<TrafficPackage, "fileUrl" | "packagedAt">>;
  hasDeliveryReceipt: boolean;
}

export interface ReleaseReadinessResult {
  status: "ready" | "blocked" | "warnings";
  readySignals: string[];
  blockers: string[];
  warnings: string[];
}

/**
 * Compute release readiness by walking the KB release checklist.
 * Missing approval items only stop the client-facing release advancement.
 */
export function computeReleaseReadiness(
  input: ReleaseReadinessInput,
): ReleaseReadinessResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const readySignals: string[] = [];

  // KB rule: naming encodes 6 fields
  if (!input.version.fileName) {
    blockers.push("File name not set");
  } else {
    readySignals.push("File name is set");
  }

  // KB rule: QC must be passed at at least finish round, ideally release round
  const finishQC = input.qcPasses.find(
    (p) =>
      p.round === "finish" && (p.result === "passed" || p.result === "waived"),
  );
  const releaseQC = input.qcPasses.find(
    (p) =>
      p.round === "release" && (p.result === "passed" || p.result === "waived"),
  );
  if (!finishQC) {
    blockers.push("Finish QC not passed");
  } else {
    readySignals.push(`Finish QC ${finishQC.result}`);
  }
  if (!releaseQC) {
    warnings.push("Final check QC not yet passed");
  } else {
    readySignals.push(`Final check QC ${releaseQC.result}`);
  }

  // KB rule: legal state must be explicit + approved
  if (!input.version.legalState) {
    blockers.push("Disclaimer version not specified");
  }
  const approvedLegal = input.legalCopies.some((l) => l.approvedAt !== null);
  if (input.legalCopies.length > 0 && !approvedLegal) {
    blockers.push("Legal supers exist but none approved");
  }
  if (approvedLegal) {
    readySignals.push("Legal supers approved");
  }

  // KB rule: rights state
  if (input.version.rightsState === "internal") {
    warnings.push("Version still marked Internal only; rights clearance needed");
  }
  if (input.version.rightsState === "expired") {
    blockers.push("Rights window has expired");
  }
  if (input.version.rightsState === "release_safe") {
    readySignals.push("Rights cleared to release");
  }

  // KB rule: at least one traffic package packaged
  const packagedCount = input.trafficPackages.filter(
    (p) => p.fileUrl && p.packagedAt,
  ).length;
  if (packagedCount === 0) {
    blockers.push("No delivery package built for a destination yet");
  } else {
    readySignals.push(
      `File ready for ${packagedCount} destination package${packagedCount === 1 ? "" : "s"}`,
    );
  }

  // KB rule: status must have reached releasesafe before you claim ready
  if (input.version.status === "wip") {
    blockers.push("Still In progress");
  }
  if (input.version.status === "review") {
    blockers.push("Still In review");
  }
  if (input.version.status === "finishsafe") {
    warnings.push("QC passed, not yet Cleared to deliver");
  }
  if (input.version.status === "delivered" && !input.hasDeliveryReceipt) {
    warnings.push("No delivery confirmation logged yet");
  }

  const resultStatus: ReleaseReadinessResult["status"] =
    blockers.length > 0 ? "blocked" : warnings.length > 0 ? "warnings" : "ready";

  return { status: resultStatus, readySignals, blockers, warnings };
}

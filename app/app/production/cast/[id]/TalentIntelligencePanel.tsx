"use client";

import { UNION_STATUS_CONFIG } from "@/lib/cast-types";

interface ProjectCastItem {
  id: string;
  bookingStatus: string;
  characterName: string | null;
  roleType: string | null;
  projectId: string;
  releaseFormStatus?: string;
  w9Status?: string;
  totalFee?: number | null;
  dayRate?: number | null;
  usageTerritory?: string | null;
  usageDuration?: string | null;
  broadcastAllowed?: boolean;
  paidSocialAllowed?: boolean;
  travelRequired?: boolean;
  project: { title: string; status: string; deletedAt: string | null };
  _count: { deliverables: number };
}

interface CastMemberForIntel {
  id: string;
  name: string;
  agentName: string | null;
  agentEmail: string | null;
  agentPhone: string | null;
  city: string | null;
  state: string | null;
  unionStatus: string;
  website: string | null;
  imdbUrl: string | null;
  mediaKitUrl: string | null;
  shirtSize: string | null;
  pantSize: string | null;
  shoeSize: string | null;
  dressSize: string | null;
  tags: string | null;
  notes: string | null;
  influencerTier: string;
  contentNiche: string | null;
  preferredFormats: string | null;
  projectCasts: ProjectCastItem[];
}

function money(value: number | null | undefined) {
  if (value == null) return "Missing";
  return `$${Math.round(value).toLocaleString()}`;
}

function normalizeUrl(url: string | null | undefined) {
  return url?.trim().replace(/\/+$/, "").toLowerCase() || null;
}

function InfoTile({
  label,
  value,
  warn,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div
      className={`border p-3 ${warn ? "border-yellow-500/50 bg-yellow-500/10" : "border-card-border bg-black/25"}`}
    >
      <div className="text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </div>
      <div
        className={`mt-1 text-xs ${warn ? "text-yellow-100" : "text-chrome"}`}
      >
        {value}
      </div>
    </div>
  );
}

export default function TalentIntelligencePanel({
  member,
}: {
  member: CastMemberForIntel;
}) {
  const activeAssignments = member.projectCasts.filter(
    (pc) => pc.project.deletedAt === null,
  );
  const latestAssignment =
    activeAssignments[0] ?? member.projectCasts[0] ?? null;
  const assignmentCount = member.projectCasts.length;
  const confirmedAssignments = member.projectCasts.filter((pc) =>
    ["BOOKED", "CONFIRMED"].includes(pc.bookingStatus),
  ).length;
  const releaseMissing = member.projectCasts.filter(
    (pc) => pc.releaseFormStatus && pc.releaseFormStatus !== "SIGNED",
  ).length;
  const w9Missing = member.projectCasts.filter(
    (pc) => pc.w9Status && pc.w9Status !== "RECEIVED",
  ).length;
  const ageText =
    `${member.tags ?? ""} ${member.notes ?? ""} ${member.projectCasts.map((pc) => pc.characterName ?? "").join(" ")}`.toLowerCase();
  const isYouth =
    /\bminor|youth|kid|child|children|teen|guardian|parent\b/.test(ageText);
  const wardrobeMissing =
    !member.shirtSize &&
    !member.pantSize &&
    !member.shoeSize &&
    !member.dressSize;
  const localStatus =
    member.city || member.state
      ? `${member.city ?? "Unknown city"}, ${member.state ?? "Unknown state"}`
      : "Missing";
  const duplicateLinkFields = [
    ["Resume URL", normalizeUrl(member.website)],
    ["Actors Access URL", normalizeUrl(member.imdbUrl)],
    ["Agency Profile URL", normalizeUrl(member.mediaKitUrl)],
  ];
  const duplicateUrls = duplicateLinkFields
    .filter(([, url]) => url)
    .reduce<Record<string, string[]>>((acc, [label, url]) => {
      if (!url) return acc;
      acc[url] = [...(acc[url] ?? []), label ?? "URL"];
      return acc;
    }, {});
  const duplicatedLabels = Object.entries(duplicateUrls)
    .filter(([, labels]) => labels.length > 1)
    .map(([url, labels]) => `${labels.join(", ")} share ${url}`);
  const usageItems = member.projectCasts
    .map((pc) =>
      [
        pc.usageTerritory ? `Territory: ${pc.usageTerritory}` : null,
        pc.usageDuration ? `Duration: ${pc.usageDuration}` : null,
        pc.broadcastAllowed ? "Broadcast allowed" : null,
        pc.paidSocialAllowed ? "Paid social allowed" : null,
      ]
        .filter(Boolean)
        .join(" / "),
    )
    .filter(Boolean);

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Talent Checklist
        </h2>
        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Compliance checks
        </span>
      </div>
      <div className="dashboard-card-body space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <InfoTile
            label="Booking Status"
            value={latestAssignment?.bookingStatus ?? "Not assigned"}
            warn={!latestAssignment}
          />
          <InfoTile
            label="Project Assignments"
            value={`${assignmentCount} total / ${confirmedAssignments} confirmed`}
            warn={assignmentCount === 0}
          />
          <InfoTile
            label="Agency Contact"
            value={
              member.agentEmail ||
              member.agentPhone ||
              member.agentName ||
              "Missing"
            }
            warn={!member.agentEmail && !member.agentPhone}
          />
          <InfoTile
            label="Usual Rate"
            value={
              latestAssignment
                ? `Fee ${money(latestAssignment.totalFee)} / Day ${money(latestAssignment.dayRate)}`
                : "Missing"
            }
            warn={!latestAssignment?.totalFee && !latestAssignment?.dayRate}
          />
          <InfoTile
            label="Union Status"
            /* The detail card beside this one already maps the value. This
               tile printed the stored enum, so the same member read
               "Non-Union" in one panel and NON_UNION in the other. */
            value={
              UNION_STATUS_CONFIG.find((u) => u.value === member.unionStatus)?.label ??
              member.unionStatus
            }
          />
          <InfoTile
            label="Age Flag"
            value={
              isYouth
                ? "Possible minor, needs review"
                : "Adult or unknown"
            }
            warn={isYouth}
          />
          <InfoTile
            label="Release Status"
            value={
              releaseMissing > 0
                ? `${releaseMissing} missing`
                : assignmentCount > 0
                  ? "No missing release flagged"
                  : "Missing"
            }
            warn={releaseMissing > 0 || assignmentCount === 0}
          />
          <InfoTile
            label="Wardrobe Fields"
            value={
              wardrobeMissing
                ? "Missing wardrobe sizes"
                : "Wardrobe fields present"
            }
            warn={wardrobeMissing}
          />
          <InfoTile
            label="Travel / Local"
            value={
              latestAssignment?.travelRequired
                ? `Travel required / ${localStatus}`
                : localStatus
            }
            warn={!member.city && !member.state}
          />
          <InfoTile
            label="Missing Documents"
            value={
              [
                releaseMissing ? `${releaseMissing} releases` : null,
                w9Missing ? `${w9Missing} W-9s` : null,
              ]
                .filter(Boolean)
                .join(", ") || "None flagged"
            }
            warn={releaseMissing > 0 || w9Missing > 0}
          />
          <InfoTile
            label="Suitability Tags"
            value={
              [member.tags, member.contentNiche, member.preferredFormats]
                .filter(Boolean)
                .join(" / ") || "Missing"
            }
            warn={!member.tags && !member.contentNiche}
          />
          <InfoTile
            label="Usage / Buyout"
            value={usageItems[0] ?? "Requires review"}
            warn={usageItems.length === 0}
          />
        </div>

        {isYouth ? (
          <div className="border border-red-500/50 bg-red-500/10 p-3 text-xs text-red-100">
            <div className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
              Youth Talent Checklist
            </div>
            <p className="mt-1 leading-snug">
              Guardian/parent contact, minor release paperwork,
              school-hour/work-hour notes, and set safety considerations require
              review. Do not claim legal compliance automatically;
              state-specific rules must be checked.
            </p>
          </div>
        ) : null}

        {duplicatedLabels.length > 0 ? (
          <div className="border border-yellow-500/50 bg-yellow-500/10 p-3 text-xs text-yellow-100">
            <div className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
              Duplicate Link Flag
            </div>
            <ul className="mt-1 space-y-1">
              {duplicatedLabels.map((label) => (
                <li key={label}>- {label}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

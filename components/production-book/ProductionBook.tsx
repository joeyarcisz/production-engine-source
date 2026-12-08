/**
 * ProductionBook: HTML rendering of a project's production book.
 * (GLM Admin clone, module 3 wave 4B.)
 *
 * Rendered at two surfaces:
 *  - /book-preview/[id]      admin-only full-bleed preview
 *  - /book/[token]           public share viewer (token-gated)
 *
 * This is the only output format. PDF generation was removed in the donor
 * (2026-04-21); shareable URLs replaced it across the whole production flow.
 *
 * PE seam: the donor stamped its own logo marks and company name into the
 * letterhead, cover, and footer. The twin renders client branding from the
 * project row and otherwise stays neutral (no platform branding baked into
 * a client-facing document).
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
import { formatAdminDate } from "@/lib/dates";
import React from "react";
import Image from "next/image";
import { formatTime } from "@/lib/printable-helpers";

/**
 * Domains that are allowed by next.config.ts remotePatterns AND benefit from
 * the /_next/image optimizer. For URLs outside this list, we fall back to a
 * plain <img> with `unoptimized` behavior so Next doesn't throw at runtime.
 */
const OPTIMIZABLE_HOSTS = [/\.public\.blob\.vercel-storage\.com$/];

function isOptimizable(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return OPTIMIZABLE_HOSTS.some((r) => r.test(u.hostname));
  } catch {
    return false;
  }
}

type AnyProject = any;

// ═══════════════════════════════════════════════════════
// Formatters
// ═══════════════════════════════════════════════════════

// Server component: formatAdminDate resolves the workspace's wall-clock zone
// from the request's tenant scope. The client reading this book plans travel
// off these dates, so a UTC render put shoot days on the wrong day for any
// workspace far enough east.
function formatDate(d: Date | string | null | undefined): string {
  if (!d) return "TBD";
  return formatAdminDate(d, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatCurrency(val: number | null | undefined): string {
  if (val == null) return "";
  const num = typeof val === "object" ? Number(val) : val;
  return `$${Number(num).toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(Number(num)) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function sectionPhrase(label: string) {
  return label.replace(/_/g, " ");
}

function currentCinematographyPlan(project: AnyProject) {
  const plans = (project.cinematographyPlans || []).filter(
    (plan: AnyProject) => plan.includedInProductionBook !== false,
  );
  return plans[0] ?? null;
}

function currentCinematographyVersion(plan: AnyProject) {
  return plan?.versions?.[0] ?? null;
}

// ═══════════════════════════════════════════════════════
// Primitives
// ═══════════════════════════════════════════════════════

function Letterhead({
  project,
  section,
}: {
  project: AnyProject;
  section: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-card-border pb-3 mb-6 print:mb-4">
      <div className="flex items-center gap-3">
        {project.clientLogoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={project.clientLogoUrl}
            alt={`${project.clientName ?? "Client"} logo`}
            className="max-h-8 max-w-28 object-contain"
          />
        ) : null}
        <span className="font-heading tracking-[0.18em] text-[11px] uppercase text-steel">
          {project.clientName ?? "Production Book"}
        </span>
      </div>
      <div className="text-right text-[10px] leading-relaxed text-chrome">
        <div>
          <span className="text-muted">Project:</span>{" "}
          <span className="text-steel">{project.title}</span>
        </div>
        <div>
          <span className="text-muted">Section:</span>{" "}
          <span className="text-steel">{section}</span>
        </div>
      </div>
    </div>
  );
}

function DocTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="font-heading uppercase tracking-[0.2em] text-[26px] sm:text-[32px] text-white font-bold mb-6 text-center print:text-left">
      {children}
    </h2>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="font-heading uppercase tracking-[0.12em] text-sm text-steel font-bold mt-8 mb-3 pb-1 border-b border-card-border">
      {children}
    </h3>
  );
}

function SubHeading({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="font-heading uppercase tracking-[0.08em] text-[13px] text-white font-bold mt-6 mb-3">
      {children}
    </h4>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="italic text-muted text-sm py-4">{children}</p>;
}

function MetaGrid({
  cells,
}: {
  cells: { label: string; value: React.ReactNode }[];
}) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-0 border border-card-border bg-card mb-4">
      {cells.map((c, i) => (
        <div
          key={i}
          className={`p-3 ${
            i > 0 ? "border-l border-card-border" : ""
          } ${i >= 2 ? "border-t md:border-t-0 border-card-border" : ""}`}
        >
          <div className="font-heading uppercase tracking-[0.12em] text-[10px] text-muted mb-1">
            {c.label}
          </div>
          <div className="text-sm text-steel break-words">{c.value || ""}</div>
        </div>
      ))}
    </div>
  );
}

type Col = {
  header: string;
  width?: number;
  align?: "left" | "right" | "center";
};

function StyledTable({
  columns,
  rows,
  variant = "default",
}: {
  columns: Col[];
  rows: React.ReactNode[][];
  variant?: "default" | "dark";
}) {
  const totalWidth = columns.reduce((s, c) => s + (c.width ?? 1), 0);
  return (
    <div className="border border-card-border mb-5 overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr
            className={
              variant === "dark" ? "bg-navy text-white" : "bg-card text-steel"
            }
          >
            {columns.map((c, i) => (
              <th
                key={i}
                style={{ width: `${((c.width ?? 1) / totalWidth) * 100}%` }}
                className={`font-heading uppercase tracking-[0.1em] text-[11px] font-bold px-3 py-2 text-${
                  c.align ?? "left"
                } border-b border-card-border`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr
              key={r}
              className="border-t border-card-border/60 hover:bg-card/60"
            >
              {row.map((cell, c) => (
                <td
                  key={c}
                  className={`px-3 py-2 align-top text-${
                    columns[c]?.align ?? "left"
                  } text-steel`}
                >
                  {cell ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AmountRow({
  label,
  value,
  subdued = false,
}: {
  label: string;
  value: React.ReactNode;
  subdued?: boolean;
}) {
  return (
    <div
      className={`flex justify-between items-center py-2 px-3 border-t border-card-border ${
        subdued ? "text-muted text-sm" : "text-steel"
      }`}
    >
      <span className="font-heading uppercase tracking-[0.08em] text-[11px]">
        {label}
      </span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function AmountGrandTotal({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex justify-between items-center mt-3 py-3 px-3 border-t-2 border-steel bg-card">
      <span className="font-heading uppercase tracking-[0.14em] text-sm text-white font-bold">
        {label}
      </span>
      <span className="font-heading text-lg text-white tabular-nums font-bold">
        {value}
      </span>
    </div>
  );
}

function Section({
  project,
  title,
  id,
  children,
}: {
  project: AnyProject;
  title: string;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className="py-10 sm:py-14 break-inside-avoid print:py-6 scroll-mt-20"
    >
      <Letterhead project={project} section={title} />
      <DocTitle>{title}</DocTitle>
      <div>{children}</div>
    </section>
  );
}

// ═══════════════════════════════════════════════════════
// Sections
// ═══════════════════════════════════════════════════════

function CoverSection({ project }: { project: AnyProject }) {
  const scheduleDays = project.scheduleDays || [];
  const firstDate = scheduleDays[0]?.date ?? null;
  const lastDate = scheduleDays[scheduleDays.length - 1]?.date ?? null;
  const dateRange = firstDate
    ? lastDate && firstDate !== lastDate
      ? `${formatDate(firstDate)} - ${formatDate(lastDate)}`
      : formatDate(firstDate)
    : null;

  const confirmed = (project.projectLocations || []).filter(
    (pl: AnyProject) =>
      pl.location?.status === "CONFIRMED" ||
      pl.location?.status === "CONTRACTED",
  );
  const primary =
    confirmed[0]?.location ?? project.projectLocations?.[0]?.location ?? null;
  // "Generated on" had no timeZone at all, so it read in whatever zone the
  // serverless region ran in.
  const generated = formatAdminDate(new Date(), {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <section
      id="cover"
      className="min-h-[70vh] sm:min-h-[85vh] flex flex-col items-center justify-center text-center py-16 px-4 border-b border-card-border relative overflow-hidden"
    >
      {/* Subtle spine mark */}
      <div className="absolute top-6 left-1/2 -translate-x-1/2 font-heading text-[10px] tracking-[0.3em] text-muted uppercase">
        Production Book
      </div>

      {project.clientLogoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={project.clientLogoUrl}
          alt={`${project.clientName ?? "Client"} logo`}
          className="mb-8 max-h-24 max-w-[240px] object-contain"
        />
      ) : null}

      <h1 className="font-heading font-bold uppercase tracking-[0.04em] text-4xl sm:text-6xl lg:text-7xl text-white leading-[1.05] max-w-3xl mb-6">
        {project.title}
      </h1>

      {project.clientName && (
        <div className="font-heading tracking-[0.18em] uppercase text-sm text-steel mb-1">
          {project.clientName}
        </div>
      )}
      {project.agency && (
        <div className="text-sm text-chrome mb-6">{project.agency}</div>
      )}

      <div className="text-sm text-chrome space-y-1 mb-10">
        {dateRange && <div>{dateRange}</div>}
        {primary?.city && (
          <div>{[primary.city, primary.state].filter(Boolean).join(", ")}</div>
        )}
        {!primary?.city && project.shootLocation && (
          <div>{project.shootLocation}</div>
        )}
      </div>

      <div className="font-heading tracking-[0.3em] uppercase text-[10px] text-red-600 border border-red-900/60 px-3 py-1 mb-10">
        Confidential
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 font-heading tracking-[0.2em] text-[10px] text-muted uppercase">
        Generated {generated}
      </div>
    </section>
  );
}

function TableOfContents({
  project,
  sections,
}: {
  project: AnyProject;
  sections: { id: string; title: string }[];
}) {
  return (
    <nav id="toc" className="py-10 sm:py-14 border-b border-card-border">
      <Letterhead project={project} section="Contents" />
      <DocTitle>Contents</DocTitle>
      <ol className="grid sm:grid-cols-2 gap-2 max-w-3xl mx-auto counter-reset-[section]">
        {sections.map((s, i) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              className="flex items-center justify-between gap-3 border border-card-border px-4 py-3 bg-card hover:border-steel transition-colors group"
            >
              <span className="flex items-center gap-3">
                <span className="font-heading tabular-nums text-[11px] text-muted group-hover:text-steel">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="font-heading uppercase tracking-[0.1em] text-sm text-steel group-hover:text-white">
                  {s.title}
                </span>
              </span>
              <span className="text-muted group-hover:text-steel">→</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function CreativeBriefSection({ project }: { project: AnyProject }) {
  const treatments = project.treatments || [];
  const approved = treatments.find((t: AnyProject) => t.status === "APPROVED");
  const submitted = treatments.find(
    (t: AnyProject) => t.status === "SUBMITTED",
  );
  const treatment = approved ?? submitted ?? treatments[0] ?? null;

  return (
    <Section project={project} title="Creative Brief" id="creative-brief">
      {treatment ? (
        <>
          <MetaGrid
            cells={[
              { label: "Version", value: `v${treatment.version}` },
              { label: "Status", value: sectionPhrase(treatment.status) },
              { label: "Title", value: treatment.title },
              { label: "Created By", value: treatment.createdBy },
            ]}
          />
          {treatment.content ? (
            <div className="prose prose-invert max-w-none text-steel leading-relaxed whitespace-pre-wrap text-[15px]">
              {treatment.content}
            </div>
          ) : (
            <EmptyState>
              No content text provided. See attached files.
            </EmptyState>
          )}
          {treatment.files?.length > 0 && (
            <>
              <SectionHeading>Attached Files</SectionHeading>
              <ul className="space-y-2">
                {treatment.files.map((f: AnyProject) => (
                  <li key={f.id}>
                    <a
                      href={f.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-3 border border-card-border bg-card px-3 py-2 hover:border-steel transition-colors"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="font-heading uppercase text-[10px] tracking-[0.1em] text-muted border border-card-border px-2 py-0.5 shrink-0">
                          {(f.fileType || "FILE").split("/").pop()}
                        </span>
                        <span className="text-steel truncate text-sm">
                          {f.fileName}
                        </span>
                      </span>
                      <span className="text-muted text-xs">View ↗</span>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      ) : (
        <EmptyState>No treatment submitted yet.</EmptyState>
      )}
    </Section>
  );
}

function isImageUrl(url: string | null | undefined, fileType?: string | null) {
  if (!url) return false;
  if (fileType?.startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i.test(url);
}

function VisualReferencesSection({ project }: { project: AnyProject }) {
  const items = (project.referenceItems || []).filter(
    (item: AnyProject) =>
      item.category === "REFERENCE" ||
      item.category === "MOOD" ||
      item.category === "STORYBOARD",
  );
  return (
    <Section project={project} title="Visual References" id="visual-references">
      {items.length === 0 ? (
        <EmptyState>No reference items added yet.</EmptyState>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {items.map((item: AnyProject) => {
            const imgUrl = isImageUrl(item.fileUrl, item.fileType)
              ? item.fileUrl
              : isImageUrl(item.externalUrl)
                ? item.externalUrl
                : null;
            const linkOut = item.externalUrl || item.fileUrl;
            const Wrap = ({ children }: { children: React.ReactNode }) =>
              linkOut ? (
                <a
                  href={linkOut}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block group"
                >
                  {children}
                </a>
              ) : (
                <div className="group">{children}</div>
              );

            return (
              <Wrap key={item.id}>
                <figure className="border border-card-border bg-card overflow-hidden hover:border-steel transition-colors">
                  <div className="relative aspect-[4/3] bg-black flex items-center justify-center overflow-hidden">
                    {imgUrl ? (
                      isOptimizable(imgUrl) ? (
                        <Image
                          src={imgUrl}
                          alt={item.title}
                          fill
                          sizes="(min-width: 1024px) 220px, (min-width: 640px) 33vw, 50vw"
                          className="object-cover group-hover:scale-[1.02] transition-transform duration-500"
                        />
                      ) : (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={imgUrl}
                          alt={item.title}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500"
                        />
                      )
                    ) : (
                      <div className="text-center p-3">
                        <div className="font-heading uppercase tracking-[0.16em] text-[10px] text-muted mb-2">
                          {sectionPhrase(item.category)}
                        </div>
                        <div className="text-xs text-chrome break-all line-clamp-3">
                          {item.sourceAttribution ||
                            item.externalUrl ||
                            item.fileUrl ||
                            ""}
                        </div>
                      </div>
                    )}
                  </div>
                  <figcaption className="p-3 border-t border-card-border">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-heading uppercase tracking-[0.12em] text-[10px] text-muted">
                        {sectionPhrase(item.category)}
                      </span>
                    </div>
                    <div className="text-sm text-steel leading-snug line-clamp-2">
                      {item.title}
                    </div>
                  </figcaption>
                </figure>
              </Wrap>
            );
          })}
        </div>
      )}
    </Section>
  );
}

function CinematographyPlanSection({
  project,
  plan,
}: {
  project: AnyProject;
  plan: AnyProject;
}) {
  const current = currentCinematographyVersion(plan);
  if (!current) return null;

  return (
    <Section
      project={project}
      title="Cinematography Plan"
      id="cinematography-plan"
    >
      <MetaGrid
        cells={[
          {
            label: "Version",
            value: `v${plan.currentVersion ?? current.version}`,
          },
          { label: "Status", value: sectionPhrase(plan.status ?? "draft") },
          {
            label: "Audience",
            value: sectionPhrase(plan.audience ?? "internal"),
          },
          {
            label: "DP Confirmation",
            value: plan.needsDpConfirmation
              ? "Needs confirmation"
              : "Confirmed",
          },
        ]}
      />
      <PlanDocBlock title="The Look" text={current.look} />
      <PlanDocBlock title="Camera & Lensing" text={current.cameraAndLensing} />
      <PlanDocBlock title="The Lighting" text={current.lighting} />
    </Section>
  );
}

function PlanDocBlock({
  title,
  text,
}: {
  title: string;
  text: string | null | undefined;
}) {
  if (!text?.trim()) return null;
  return (
    <>
      <SectionHeading>{title}</SectionHeading>
      <div className="whitespace-pre-wrap text-sm leading-7 text-chrome">
        {text}
      </div>
    </>
  );
}

/**
 * `includeRates` is the same gate CrewContactsSection and
 * EquipmentManifestSection carry. Locations did not have it, so the location
 * day rate rendered on the public share link, which /book/[token] pins to
 * false precisely so a client cannot read what the production pays.
 */
function LocationsSection({
  project,
  includeRates,
}: {
  project: AnyProject;
  includeRates: boolean;
}) {
  const projectLocations = (project.projectLocations || []).filter(
    (pl: AnyProject) => {
      const st = pl.status;
      return st !== "RELEASED";
    },
  );

  return (
    <Section project={project} title="Locations" id="locations">
      {projectLocations.length === 0 ? (
        <EmptyState>No locations linked yet.</EmptyState>
      ) : (
        <div className="space-y-10">
          {projectLocations.map((pl: AnyProject) => {
            const loc = pl.location;
            if (!loc) return null;
            const photos = loc.photos || [];

            return (
              <article
                key={loc.id}
                className="border border-card-border bg-card"
              >
                <header className="p-4 border-b border-card-border flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="font-heading uppercase tracking-[0.08em] text-lg text-white font-bold">
                    {loc.name}
                  </h4>
                  <span className="font-heading uppercase tracking-[0.12em] text-[10px] text-muted">
                    {sectionPhrase(pl.status)}
                  </span>
                </header>

                {photos.length > 0 && (
                  <div
                    className={`grid gap-1 ${
                      photos.length === 1
                        ? "grid-cols-1"
                        : photos.length === 2
                          ? "grid-cols-2"
                          : "grid-cols-2 sm:grid-cols-3"
                    }`}
                  >
                    {photos.slice(0, 6).map((p: AnyProject) =>
                      isOptimizable(p.url) ? (
                        <div
                          key={p.id}
                          className="relative w-full aspect-[4/3] bg-black"
                        >
                          <Image
                            src={p.url}
                            alt={p.caption || loc.name}
                            fill
                            sizes="(min-width: 640px) 280px, 50vw"
                            className="object-cover"
                          />
                        </div>
                      ) : (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          key={p.id}
                          src={p.url}
                          alt={p.caption || loc.name}
                          loading="lazy"
                          className="w-full aspect-[4/3] object-cover"
                        />
                      ),
                    )}
                  </div>
                )}
                {photos.length > 6 && (
                  <div className="px-4 py-2 text-xs text-muted border-b border-card-border">
                    + {photos.length - 6} more photos on file
                  </div>
                )}

                <div className="p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                    <div>
                      <div className="font-heading uppercase tracking-[0.12em] text-[10px] text-muted mb-0.5">
                        Address
                      </div>
                      <div className="text-steel">
                        {[loc.address, loc.city, loc.state, loc.zip]
                          .filter(Boolean)
                          .join(", ") || ""}
                      </div>
                    </div>
                    <div>
                      <div className="font-heading uppercase tracking-[0.12em] text-[10px] text-muted mb-0.5">
                        GPS
                      </div>
                      <div className="text-steel">{loc.gps ?? ""}</div>
                    </div>
                    {includeRates && (
                      <div>
                        <div className="font-heading uppercase tracking-[0.12em] text-[10px] text-muted mb-0.5">
                          Daily Rate
                        </div>
                        <div className="text-steel">
                          {loc.dailyRate == null
                            ? ""
                            : formatCurrency(Number(loc.dailyRate))}
                        </div>
                      </div>
                    )}
                  </div>

                  {loc.notes && (
                    <p className="text-sm text-chrome leading-relaxed whitespace-pre-wrap">
                      {loc.notes}
                    </p>
                  )}

                  {loc.agreements?.length > 0 && (
                    <div className="pt-2 border-t border-card-border/60 text-xs text-muted">
                      {loc.agreements.length} location release
                      {loc.agreements.length > 1 ? "s" : ""} attached
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </Section>
  );
}

function SafetyPlanSection({ project }: { project: AnyProject }) {
  const plan = project.safetyPlan;
  if (!plan) {
    return (
      <Section project={project} title="Safety Plan" id="safety-plan">
        <EmptyState>No safety plan on file.</EmptyState>
      </Section>
    );
  }
  const risks = plan.risks || [];
  const equip = plan.equipment || [];
  const certs = plan.certifications || [];

  return (
    <Section project={project} title="Safety Plan" id="safety-plan">
      <MetaGrid
        cells={[
          {
            label: "Status",
            value: plan.status ? sectionPhrase(plan.status) : "",
          },
          { label: "Officer", value: plan.safetyOfficer ?? "" },
          { label: "Hospital", value: plan.hospitalName ?? "" },
          { label: "Risks", value: String(risks.length) },
        ]}
      />
      {risks.length > 0 && (
        <>
          <SectionHeading>Identified Risks</SectionHeading>
          <StyledTable
            variant="dark"
            columns={[
              { header: "Risk", width: 3 },
              { header: "Severity", width: 1 },
              { header: "Likelihood", width: 1 },
              { header: "Mitigation", width: 3 },
            ]}
            rows={risks.map((r: AnyProject) => [
              r.description ?? "",
              r.severity ?? "",
              r.likelihood ?? "",
              r.mitigation ?? "",
            ])}
          />
        </>
      )}
      {equip.length > 0 && (
        <>
          <SectionHeading>Required Safety Equipment</SectionHeading>
          <StyledTable
            columns={[
              { header: "Item", width: 3 },
              { header: "Quantity", width: 1, align: "center" },
              { header: "Notes", width: 2 },
            ]}
            rows={equip.map((e: AnyProject) => [
              e.name ?? e.item ?? "",
              String(e.quantity ?? ""),
              e.notes ?? "",
            ])}
          />
        </>
      )}
      {certs.length > 0 && (
        <>
          <SectionHeading>Certifications on File</SectionHeading>
          <StyledTable
            columns={[
              { header: "Crew Member", width: 2 },
              { header: "Certification", width: 2 },
              { header: "Expires", width: 1 },
            ]}
            rows={certs.map((c: AnyProject) => [
              c.crewMember?.name ?? c.personName ?? "",
              c.certificationType ?? c.certType ?? "",
              formatDate(c.expiresAt ?? c.expirationDate),
            ])}
          />
        </>
      )}
      {plan.notes && (
        <p className="text-sm text-chrome leading-relaxed whitespace-pre-wrap mt-4">
          {plan.notes}
        </p>
      )}
    </Section>
  );
}

function CrewContactsSection({
  project,
  includeRates,
}: {
  project: AnyProject;
  includeRates: boolean;
}) {
  const crew = project.projectCrew || [];
  return (
    <Section project={project} title="Crew Contacts" id="crew-contacts">
      {crew.length === 0 ? (
        <EmptyState>No crew confirmed yet.</EmptyState>
      ) : (
        <StyledTable
          variant="dark"
          columns={[
            { header: "Name", width: 2 },
            { header: "Role", width: 1.5 },
            { header: "Phone", width: 1.5 },
            { header: "Email", width: 2.5 },
            ...(includeRates
              ? [{ header: "Day Rate", width: 1, align: "right" as const }]
              : []),
          ]}
          rows={crew.map((pc: AnyProject) => {
            const base: React.ReactNode[] = [
              pc.crewMember?.name ?? pc.name ?? "",
              pc.role ?? "",
              pc.crewMember?.phone ? (
                <a
                  href={`tel:${pc.crewMember.phone}`}
                  className="text-steel hover:text-white underline decoration-muted"
                >
                  {pc.crewMember.phone}
                </a>
              ) : (
                ""
              ),
              pc.crewMember?.email ? (
                <a
                  href={`mailto:${pc.crewMember.email}`}
                  className="text-steel hover:text-white underline decoration-muted break-all"
                >
                  {pc.crewMember.email}
                </a>
              ) : (
                ""
              ),
            ];
            return includeRates
              ? [...base, pc.dayRate ? formatCurrency(Number(pc.dayRate)) : ""]
              : base;
          })}
        />
      )}
    </Section>
  );
}

function ProductionScheduleSection({ project }: { project: AnyProject }) {
  const days = project.scheduleDays || [];
  return (
    <Section project={project} title="Production Schedule" id="schedule">
      {days.length === 0 ? (
        <EmptyState>No schedule days built yet.</EmptyState>
      ) : (
        <StyledTable
          variant="dark"
          columns={[
            { header: "Date", width: 1.5 },
            { header: "Start", width: 1 },
            { header: "Wrap", width: 1 },
            { header: "Location", width: 2.5 },
            { header: "Crew", width: 1, align: "center" },
            { header: "Equip", width: 1, align: "center" },
          ]}
          rows={days.map((d: AnyProject) => [
            formatDate(d.date),
            formatTime(d.startTime),
            formatTime(d.wrapTime),
            d.locationName ?? "",
            String(d.crewAssignments?.length ?? 0),
            String(d.equipmentAssignments?.length ?? 0),
          ])}
        />
      )}
    </Section>
  );
}

function CallSheetsSection({ project }: { project: AnyProject }) {
  const sheets = project.callSheets || [];
  return (
    <Section project={project} title="Call Sheets" id="call-sheets">
      {sheets.length === 0 ? (
        <EmptyState>No call sheets generated yet.</EmptyState>
      ) : (
        <>
          <p className="text-sm text-chrome mb-4">
            {sheets.length} call sheet{sheets.length > 1 ? "s" : ""} on file.
            Full detail is distributed separately. Below is the summary.
          </p>
          <StyledTable
            variant="dark"
            columns={[
              { header: "Date", width: 1.5 },
              { header: "Call", width: 1 },
              { header: "Wrap", width: 1 },
              { header: "Location", width: 2.5 },
              { header: "Crew", width: 1, align: "center" },
            ]}
            rows={sheets.map((cs: AnyProject) => [
              formatDate(cs.shootDate),
              formatTime(cs.callTime),
              formatTime(cs.wrapTime),
              cs.locationName ?? "",
              String(cs.crewCalls?.length ?? 0),
            ])}
          />
        </>
      )}
    </Section>
  );
}

function ShotListsSection({ project }: { project: AnyProject }) {
  const lists = project.shotLists || [];
  return (
    <Section project={project} title="Shot Lists" id="shot-lists">
      {lists.length === 0 ? (
        <EmptyState>No shot lists built yet.</EmptyState>
      ) : (
        <div className="space-y-8">
          {lists.map((sl: AnyProject) => (
            <div key={sl.id}>
              <SubHeading>{sl.title}</SubHeading>
              {sl.shots?.length > 0 ? (
                <StyledTable
                  columns={[
                    { header: "#", width: 0.6, align: "center" },
                    { header: "Description", width: 4 },
                    { header: "Size", width: 1 },
                    { header: "Lens", width: 1 },
                    { header: "Movement", width: 1.2 },
                    { header: "Notes", width: 2 },
                  ]}
                  rows={sl.shots.map((shot: AnyProject) => [
                    String(shot.shotNumber),
                    shot.description ?? "",
                    shot.size ?? "",
                    shot.lens ?? "",
                    shot.movement ?? "",
                    shot.notes ?? "",
                  ])}
                />
              ) : (
                <EmptyState>No shots in this list yet.</EmptyState>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function EquipmentManifestSection({
  project,
  includeRates,
}: {
  project: AnyProject;
  includeRates: boolean;
}) {
  const items = project.projectEquipment || [];
  const catMap = new Map<string, AnyProject[]>();
  for (const item of items) {
    const cat = item.category || "Uncategorized";
    if (!catMap.has(cat)) catMap.set(cat, []);
    catMap.get(cat)!.push(item);
  }
  const groups = Array.from(catMap.entries());
  const grand = items.reduce(
    (sum: number, i: AnyProject) =>
      sum + (Number(i.dailyRate) || 0) * i.quantity,
    0,
  );

  return (
    <Section project={project} title="Equipment Manifest" id="equipment">
      {groups.length === 0 ? (
        <EmptyState>No equipment assigned yet.</EmptyState>
      ) : (
        <div className="space-y-6">
          {groups.map(([cat, catItems]) => {
            const catTotal = catItems.reduce(
              (sum, i) => sum + (Number(i.dailyRate) || 0) * i.quantity,
              0,
            );
            return (
              <div key={cat}>
                <SubHeading>{cat}</SubHeading>
                <StyledTable
                  columns={[
                    { header: "Item", width: 3 },
                    { header: "Qty", width: 0.6, align: "center" },
                    ...(includeRates
                      ? [
                          { header: "Rate", width: 1, align: "right" as const },
                          {
                            header: "Total",
                            width: 1,
                            align: "right" as const,
                          },
                        ]
                      : []),
                    { header: "Notes", width: 2 },
                  ]}
                  rows={catItems.map((item) =>
                    includeRates
                      ? [
                          item.itemName,
                          String(item.quantity),
                          formatCurrency(Number(item.dailyRate)),
                          item.dailyRate == null
                            ? ""
                            : formatCurrency(
                                Number(item.dailyRate) * item.quantity,
                              ),
                          item.notes ?? "",
                        ]
                      : [
                          item.itemName,
                          String(item.quantity),
                          item.notes ?? "",
                        ],
                  )}
                />
                {includeRates && (
                  <AmountRow
                    label={`${cat} Subtotal`}
                    value={formatCurrency(catTotal)}
                    subdued
                  />
                )}
              </div>
            );
          })}
          {includeRates && (
            <AmountGrandTotal
              label="Grand Total"
              value={formatCurrency(grand)}
            />
          )}
        </div>
      )}
    </Section>
  );
}

function DeliverablesSection({ project }: { project: AnyProject }) {
  const items = project.deliverableItems || [];
  return (
    <Section project={project} title="Deliverables" id="deliverables">
      {items.length === 0 ? (
        <EmptyState>No deliverables specified yet.</EmptyState>
      ) : (
        <StyledTable
          variant="dark"
          columns={[
            { header: "Deliverable", width: 3 },
            { header: "Format", width: 1.5 },
            { header: "Aspect", width: 1 },
            { header: "Runtime", width: 1 },
            { header: "Cuts", width: 1, align: "center" },
          ]}
          rows={items.map((d: AnyProject) => [
            d.label ?? d.title ?? "",
            d.format ?? "",
            d.aspectRatio ?? "",
            d.runtime ?? d.duration ?? "",
            String(d._count?.versions ?? 0),
          ])}
        />
      )}
    </Section>
  );
}

function BudgetSection({ project }: { project: AnyProject }) {
  const budget = project.budget;
  if (!budget) {
    return (
      <Section project={project} title="Budget Summary" id="budget">
        <EmptyState>No budget on file.</EmptyState>
      </Section>
    );
  }
  const items = budget.lineItems || [];
  const catMap = new Map<string, AnyProject[]>();
  for (const item of items) {
    const cat = item.category || "Uncategorized";
    if (!catMap.has(cat)) catMap.set(cat, []);
    catMap.get(cat)!.push(item);
  }
  const groups = Array.from(catMap.entries());

  return (
    <Section project={project} title="Budget Summary" id="budget">
      {groups.length === 0 ? (
        <EmptyState>No budget line items yet.</EmptyState>
      ) : (
        <div className="space-y-6">
          {groups.map(([cat, catItems]) => {
            const catTotal = catItems.reduce(
              (sum, li) => sum + Number(li.amount ?? 0),
              0,
            );
            return (
              <div key={cat}>
                <SubHeading>{sectionPhrase(cat)}</SubHeading>
                <StyledTable
                  variant="dark"
                  columns={[
                    { header: "Description", width: 4 },
                    { header: "Budgeted", width: 1.5, align: "right" },
                    { header: "Actual", width: 1.5, align: "right" },
                  ]}
                  rows={catItems.map((li) => [
                    li.description ?? "",
                    formatCurrency(Number(li.amount)),
                    li.actualAmount == null
                      ? ""
                      : formatCurrency(Number(li.actualAmount)),
                  ])}
                />
                <AmountRow
                  label={`${sectionPhrase(cat)} Subtotal`}
                  value={formatCurrency(catTotal)}
                  subdued
                />
              </div>
            );
          })}
          <AmountGrandTotal
            label="Grand Total"
            value={formatCurrency(Number(budget.grandTotal ?? 0))}
          />
        </div>
      )}
    </Section>
  );
}

// ═══════════════════════════════════════════════════════
// Root
// ═══════════════════════════════════════════════════════

const DEFAULT_TOC: { id: string; title: string }[] = [
  { id: "creative-brief", title: "Creative Brief" },
  { id: "visual-references", title: "Visual References" },
  { id: "locations", title: "Locations" },
  { id: "safety-plan", title: "Safety Plan" },
  { id: "crew-contacts", title: "Crew Contacts" },
  { id: "schedule", title: "Production Schedule" },
  { id: "call-sheets", title: "Call Sheets" },
  { id: "shot-lists", title: "Shot Lists" },
  { id: "equipment", title: "Equipment Manifest" },
  { id: "deliverables", title: "Deliverables" },
  { id: "budget", title: "Budget Summary" },
];

export function ProductionBook({
  project,
  includeRates = true,
  includeBudget = true,
}: {
  project: AnyProject;
  includeRates?: boolean;
  includeBudget?: boolean;
}) {
  const cinematographyPlan = currentCinematographyPlan(project);
  const toc = DEFAULT_TOC.filter((s) => includeBudget || s.id !== "budget");
  if (cinematographyPlan) {
    const insertAfter = toc.findIndex(
      (section) => section.id === "visual-references",
    );
    toc.splice(insertAfter >= 0 ? insertAfter + 1 : 0, 0, {
      id: "cinematography-plan",
      title: "Cinematography Plan",
    });
  }

  return (
    <article className="bg-black text-steel font-body max-w-4xl mx-auto px-4 sm:px-8">
      <CoverSection project={project} />
      <TableOfContents project={project} sections={toc} />
      <CreativeBriefSection project={project} />
      <VisualReferencesSection project={project} />
      {cinematographyPlan ? (
        <CinematographyPlanSection
          project={project}
          plan={cinematographyPlan}
        />
      ) : null}
      <LocationsSection project={project} includeRates={includeRates} />
      <SafetyPlanSection project={project} />
      <CrewContactsSection project={project} includeRates={includeRates} />
      <ProductionScheduleSection project={project} />
      <CallSheetsSection project={project} />
      <ShotListsSection project={project} />
      <EquipmentManifestSection project={project} includeRates={includeRates} />
      <DeliverablesSection project={project} />
      {includeBudget && <BudgetSection project={project} />}
      <footer className="py-10 text-center border-t border-card-border">
        <div className="font-heading uppercase tracking-[0.3em] text-[10px] text-muted mb-2">
          End of Book
        </div>
        <div className="text-xs text-chrome">Confidential</div>
      </footer>
    </article>
  );
}

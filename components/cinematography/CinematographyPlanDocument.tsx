import { formatAdminDate } from "@/lib/dates";
import { BrandMark } from "@/components/shared/BrandMark";
import type { WorkspaceBrand } from "@/lib/tenant-branding";
import type React from "react";

type PlanVersion = {
  title: string;
  version: number;
  look: string;
  cameraAndLensing: string;
  lighting: string;
  createdAt: Date | string;
};

type PlanAction = {
  id: string;
  category: string;
  title: string;
  detail: string;
  targetRole: string | null;
  status: string;
};

type GearSuggestion = {
  id: string;
  itemName: string;
  category: string | null;
  quantity: number;
  dailyRate?: number | null;
  notes: string | null;
  status: string;
};

type PlanNote = {
  id: string;
  body: string;
  createdAt: Date | string;
};

type ReferenceItem = {
  id: string;
  title: string;
  category: string;
  description: string | null;
  sourceAttribution: string | null;
  fileUrl: string | null;
  externalUrl: string | null;
  fileType: string | null;
};

export type CinematographyPlanDocumentData = {
  title: string;
  status: string;
  audience: string;
  needsDpConfirmation: boolean;
  currentVersion: number;
  project: {
    title: string;
    clientName: string | null;
    agency: string | null;
    projectType: string | null;
    referenceItems?: ReferenceItem[];
  };
  versions: PlanVersion[];
  actions: PlanAction[];
  gearSuggestions: GearSuggestion[];
  notes: PlanNote[];
};

const LOOK_FRAMES = [
  {
    label: "Wet Product Contrast",
    tone: "blue",
    caption: "Reflective blacktop, clean product separation, hard edge highlights.",
  },
  {
    label: "Backlit Atmosphere",
    tone: "cyan",
    caption: "Visible rain, haze, particles, and rim light through controlled atmosphere.",
  },
  {
    label: "High-Speed Impact",
    tone: "amber",
    caption: "Locked hero frames for water, pyro, flame, debris, or bullet-impact inserts.",
  },
  {
    label: "Compressed Detail",
    tone: "neutral",
    caption: "Long-lens product beauty, shallow depth, premium technical finish.",
  },
] as const;

function labelize(value: string) {
  return value.replace(/_/g, " ");
}

// Server component on a public client-facing link. The bare toLocaleDateString
// carried no timeZone, so it rendered in whatever zone the serverless region
// happened to run in; formatAdminDate uses the workspace's own zone.
function formatDate(value: Date | string) {
  return formatAdminDate(value, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function combinedPlanText(current: PlanVersion | undefined) {
  return [current?.look, current?.cameraAndLensing, current?.lighting]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}

function hasAny(text: string, words: string[]) {
  return words.some((word) => text.includes(word));
}

function excerpt(text: string, max = 460) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  const clipped = cleaned.slice(0, max);
  return `${clipped.slice(0, Math.max(0, clipped.lastIndexOf(" ")))}...`;
}

function isImageUrl(url: string | null | undefined, fileType?: string | null) {
  if (!url) return false;
  if (fileType?.startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i.test(url);
}

function referenceImageUrl(item: ReferenceItem) {
  if (isImageUrl(item.fileUrl, item.fileType)) return item.fileUrl;
  if (isImageUrl(item.externalUrl)) return item.externalUrl;
  return null;
}

function gearRows(plan: CinematographyPlanDocumentData, current: PlanVersion | undefined) {
  if (plan.gearSuggestions.length > 0) {
    return plan.gearSuggestions.slice(0, 12);
  }

  const text = combinedPlanText(current);
  const fallback = [
    ["RED V-Raptor", "Camera", "Hero camera body for master, product, and overcrank passes."],
    ["Komodo-X", "Camera", "Compact second angle and protected specialty coverage."],
    ["Ember high-speed", "Camera", "High-speed option for water, flame, debris, and impact inserts."],
    ["Generator + dimmers", "Power", "Power control for high-output exterior lighting."],
    ["Wet-weather grip", "Grip", "Rain protection, sandbags, floor protection, and safety support."],
    ["Atmosphere / haze", "Lighting", "Particle visibility through backlight and controlled texture."],
  ].filter(([name]) => {
    const lower = name.toLowerCase();
    if (lower.includes("ember")) return hasAny(text, ["ember", "high-speed", "high speed"]);
    if (lower.includes("generator")) return hasAny(text, ["generator", "dimmer", "power"]);
    if (lower.includes("wet")) return hasAny(text, ["wet", "water", "rain"]);
    if (lower.includes("atmosphere")) return hasAny(text, ["atmosphere", "haze", "particle"]);
    return text.includes(lower.split(" ")[0]);
  });

  return fallback.map(([itemName, category, notes], index) => ({
    id: `derived-${index}`,
    itemName,
    category,
    quantity: 1,
    notes,
    status: "suggested",
  }));
}

function actionRows(plan: CinematographyPlanDocumentData, current: PlanVersion | undefined) {
  if (plan.actions.length > 0) return plan.actions.slice(0, 10);

  const text = combinedPlanText(current);
  const fallback: PlanAction[] = [
    {
      id: "derived-action-dp-camera",
      category: "dp_gaffer",
      title: "DP camera approach review",
      detail:
        "Confirm camera-body assignments, frame-rate targets, protected camera positions, and whether any high-speed rental extension is worth locking.",
      targetRole: "DP",
      status: "proposed",
    },
    {
      id: "derived-action-gaffer-lighting",
      category: "lighting",
      title: "Gaffer lighting and power approval",
      detail:
        "Approve backlight direction, atmosphere visibility, power distribution, dimmer needs, and weather-protected fixture placement before schedule lock.",
      targetRole: "Gaffer",
      status: "proposed",
    },
    {
      id: "derived-action-prep",
      category: "schedule",
      title: "Prep-day technical checks",
      detail:
        "Run lens, adapter, media, high-speed exposure, and monitoring checks before first shoot day so the camera package is not solved on set.",
      targetRole: "DP / 1st AC",
      status: "proposed",
    },
  ];

  if (hasAny(text, ["water", "rain", "wet"])) {
    fallback.push({
      id: "derived-action-water",
      category: "schedule",
      title: "Water-rig timing and reset plan",
      detail:
        "Block rig setup, dry reset, floor protection, lens-control, and per-shot reset time before committing the water sequence order.",
      targetRole: "DP / Gaffer",
      status: "proposed",
    });
  }

  if (hasAny(text, ["pyro", "flame", "explosion", "bullet", "firearm"])) {
    fallback.push({
      id: "derived-action-fx",
      category: "crew",
      title: "Protected FX camera positions",
      detail:
        "Lock camera positions, safe distance, shields, and roll-before-action timing with FX/firearms lead before any live event.",
      targetRole: "DP / Safety / FX",
      status: "proposed",
    });
  }

  return fallback;
}

function referenceImages(items: ReferenceItem[] | undefined) {
  return (items ?? [])
    .map((item) => ({ item, imgUrl: referenceImageUrl(item) }))
    .filter((entry): entry is { item: ReferenceItem; imgUrl: string } =>
      Boolean(entry.imgUrl),
    )
    .slice(0, 8);
}

function TextBlock({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <div className="whitespace-pre-wrap text-sm leading-7 text-chrome">
      {text}
    </div>
  );
}

function DocSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-card-border py-7">
      <h2 className="mb-4 font-[family-name:var(--font-heading)] text-sm font-bold uppercase tracking-[0.18em] text-steel">
        {title}
      </h2>
      {children}
    </section>
  );
}

function PlanTextSection({ title, text }: { title: string; text: string }) {
  if (!text.trim()) return null;

  return (
    <section className="border-t border-card-border py-5">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
          <span className="font-[family-name:var(--font-heading)] text-sm font-bold uppercase tracking-[0.18em] text-steel">
            {title}
          </span>
          <span className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted group-open:hidden">
            Open full text
          </span>
          <span className="hidden border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted group-open:inline">
            Close
          </span>
        </summary>
        <p className="mt-4 text-sm leading-6 text-muted">{excerpt(text)}</p>
        <div className="mt-5 border-t border-card-border pt-5">
          <TextBlock text={text} />
        </div>
      </details>
    </section>
  );
}

function LookReferenceFrames({
  current,
  references,
}: {
  current: PlanVersion | undefined;
  references: Array<{ item: ReferenceItem; imgUrl: string }>;
}) {
  const text = combinedPlanText(current);
  const activeFrames = LOOK_FRAMES.filter((frame) => {
    if (frame.tone === "blue") return hasAny(text, ["wet", "rain", "water", "blacktop"]);
    if (frame.tone === "cyan") return hasAny(text, ["atmosphere", "haze", "backlight", "particle"]);
    if (frame.tone === "amber") return hasAny(text, ["pyro", "flame", "explosion", "impact", "bullet"]);
    return true;
  }).slice(0, references.length > 0 ? 4 : 6);

  return (
    <DocSection title="Look References">
      {references.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {references.map(({ item, imgUrl }) => (
            <a
              key={item.id}
              href={item.externalUrl || item.fileUrl || imgUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group block overflow-hidden border border-card-border bg-[#111]"
            >
              <figure>
                <div className="aspect-[4/3] overflow-hidden bg-[#050505]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imgUrl}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                </div>
                <figcaption className="border-t border-card-border p-3">
                  <div className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted">
                    {labelize(item.category)}
                  </div>
                  <div className="mt-1 line-clamp-2 text-sm leading-5 text-steel">
                    {item.title}
                  </div>
                  {item.sourceAttribution ? (
                    <div className="mt-1 line-clamp-1 text-[11px] text-muted">
                      {item.sourceAttribution}
                    </div>
                  ) : null}
                </figcaption>
              </figure>
            </a>
          ))}
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {activeFrames.map((frame) => (
          <figure
            key={frame.label}
            className={`overflow-hidden border border-card-border bg-[#101010] ${
              frame.tone === "amber"
                ? "shadow-[inset_0_0_70px_rgba(245,158,11,0.24)]"
                : frame.tone === "cyan"
                ? "shadow-[inset_0_0_70px_rgba(45,212,191,0.20)]"
                : frame.tone === "blue"
                ? "shadow-[inset_0_0_70px_rgba(56,189,248,0.18)]"
                : "shadow-[inset_0_0_70px_rgba(255,255,255,0.10)]"
            }`}
          >
            <div className="relative aspect-[4/3] overflow-hidden">
              <div
                className={`absolute inset-0 ${
                  frame.tone === "amber"
                    ? "bg-[radial-gradient(circle_at_28%_30%,rgba(255,230,160,0.92),transparent_18%),radial-gradient(circle_at_72%_65%,rgba(220,38,38,0.66),transparent_28%),linear-gradient(135deg,#090909,#5c2a00_48%,#0b0b0b)]"
                    : frame.tone === "cyan"
                    ? "bg-[radial-gradient(circle_at_65%_25%,rgba(190,255,255,0.85),transparent_18%),linear-gradient(140deg,#020617,#12323a_52%,#060606)]"
                    : frame.tone === "blue"
                    ? "bg-[radial-gradient(circle_at_50%_78%,rgba(125,211,252,0.45),transparent_24%),linear-gradient(160deg,#020617,#111827_52%,#020617)]"
                    : "bg-[radial-gradient(circle_at_45%_45%,rgba(255,255,255,0.34),transparent_22%),linear-gradient(145deg,#050505,#2c2c2c_46%,#080808)]"
                }`}
              />
              <div className="absolute inset-x-0 bottom-0 h-1/2 bg-[linear-gradient(180deg,transparent,rgba(0,0,0,0.72))]" />
              <div className="absolute left-4 top-4 h-16 w-28 border border-white/25 bg-black/20 backdrop-blur-[1px]" />
              <div className="absolute bottom-4 right-4 h-10 w-20 border border-white/20 bg-white/10" />
            </div>
            <figcaption className="border-t border-card-border p-3">
              <div className="font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-[0.14em] text-steel">
                {frame.label}
              </div>
              <p className="mt-1 text-xs leading-5 text-muted">{frame.caption}</p>
            </figcaption>
          </figure>
        ))}
      </div>
    </DocSection>
  );
}

function OverheadLightingPlan({
  current,
  gear,
}: {
  current: PlanVersion | undefined;
  gear: GearSuggestion[];
}) {
  const text = combinedPlanText(current);
  const hasWater = hasAny(text, ["water", "rain", "wet"]);
  const hasPyro = hasAny(text, ["pyro", "flame", "explosion", "bullet", "firearm"]);
  const hasAtmosphere = hasAny(text, ["atmosphere", "haze", "particle"]);
  const hasGenerator = gear.some((item) =>
    /generator|power|dimmer/i.test(`${item.itemName} ${item.category ?? ""}`),
  );

  return (
    <DocSection title="Overhead Lighting Plan">
      <div className="grid gap-4 lg:grid-cols-[1.45fr_0.75fr]">
        <div className="overflow-hidden border border-card-border bg-[#050505]">
          <svg
            viewBox="0 0 1000 620"
            role="img"
            aria-label="Overhead lighting and camera plan"
            className="h-auto w-full"
          >
            <defs>
              <pattern id="cine-grid" width="50" height="50" patternUnits="userSpaceOnUse">
                <path d="M 50 0 L 0 0 0 50" fill="none" stroke="#1f2937" strokeWidth="1" />
              </pattern>
              <radialGradient id="product-glow" cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="#D7F7FF" stopOpacity="0.85" />
                <stop offset="70%" stopColor="#60A5FA" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#000" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="beam" x1="0" x2="1">
                <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.46" />
                <stop offset="100%" stopColor="#FDE68A" stopOpacity="0.03" />
              </linearGradient>
            </defs>
            <rect width="1000" height="620" fill="#050505" />
            <rect width="1000" height="620" fill="url(#cine-grid)" opacity="0.58" />
            <rect x="58" y="58" width="884" height="504" fill="none" stroke="#374151" strokeWidth="2" />

            <polygon points="494,315 130,88 130,205" fill="url(#beam)" />
            <polygon points="512,315 870,92 870,205" fill="url(#beam)" />
            <polygon points="500,330 380,560 620,560" fill="#38BDF8" opacity="0.08" />
            <circle cx="500" cy="320" r="126" fill="url(#product-glow)" />

            <rect x="405" y="270" width="190" height="102" rx="8" fill="#111827" stroke="#E5E7EB" strokeWidth="2" />
            <text x="500" y="318" textAnchor="middle" fill="#FFFFFF" fontSize="25" fontWeight="700">
              PRODUCT
            </text>
            <text x="500" y="347" textAnchor="middle" fill="#9CA3AF" fontSize="17">
              hero wet-down / impact table
            </text>

            <g>
              <rect x="88" y="90" width="112" height="58" fill="#4B5563" stroke="#FDE68A" strokeWidth="2" />
              <text x="144" y="124" textAnchor="middle" fill="#FDE68A" fontSize="16" fontWeight="700">
                BACKLIGHT
              </text>
              <text x="144" y="171" textAnchor="middle" fill="#9CA3AF" fontSize="14">
                hard edge through atmosphere
              </text>
            </g>

            <g>
              <rect x="800" y="90" width="112" height="58" fill="#4B5563" stroke="#FDE68A" strokeWidth="2" />
              <text x="856" y="124" textAnchor="middle" fill="#FDE68A" fontSize="16" fontWeight="700">
                EDGE
              </text>
              <text x="856" y="171" textAnchor="middle" fill="#9CA3AF" fontSize="14">
                rim / product separation
              </text>
            </g>

            <g>
              <path d="M470 548 L500 492 L530 548 Z" fill="#111827" stroke="#38BDF8" strokeWidth="3" />
              <rect x="420" y="552" width="160" height="34" fill="#0F172A" stroke="#38BDF8" />
              <text x="500" y="576" textAnchor="middle" fill="#BAE6FD" fontSize="16" fontWeight="700">
                CAMERA LINE
              </text>
            </g>

            <g>
              <circle cx="250" cy="302" r="34" fill="#172554" stroke="#60A5FA" strokeWidth="2" />
              <text x="250" y="307" textAnchor="middle" fill="#BFDBFE" fontSize="16" fontWeight="700">
                CAM B
              </text>
              <text x="250" y="355" textAnchor="middle" fill="#9CA3AF" fontSize="14">
                protected second angle
              </text>
            </g>

            <g>
              <circle cx="750" cy="302" r="34" fill="#172554" stroke="#60A5FA" strokeWidth="2" />
              <text x="750" y="307" textAnchor="middle" fill="#BFDBFE" fontSize="16" fontWeight="700">
                CAM C
              </text>
              <text x="750" y="355" textAnchor="middle" fill="#9CA3AF" fontSize="14">
                gimbal / vertical pass
              </text>
            </g>

            {hasWater ? (
              <g>
                <rect x="640" y="214" width="144" height="52" fill="#082F49" stroke="#7DD3FC" strokeWidth="2" />
                <text x="712" y="246" textAnchor="middle" fill="#BAE6FD" fontSize="16" fontWeight="700">
                  WATER RIG
                </text>
                <path d="M650 272 C700 302 730 326 770 360" fill="none" stroke="#7DD3FC" strokeWidth="4" strokeDasharray="8 10" />
              </g>
            ) : null}

            {hasAtmosphere ? (
              <g opacity="0.9">
                <ellipse cx="500" cy="230" rx="180" ry="54" fill="#A7F3D0" opacity="0.12" />
                <text x="500" y="235" textAnchor="middle" fill="#A7F3D0" fontSize="16" fontWeight="700">
                  ATMOSPHERE LAYER
                </text>
              </g>
            ) : null}

            {hasPyro ? (
              <g>
                <rect x="96" y="430" width="164" height="62" fill="#431407" stroke="#FDBA74" strokeWidth="2" />
                <text x="178" y="456" textAnchor="middle" fill="#FED7AA" fontSize="16" fontWeight="700">
                  PROTECTED FX
                </text>
                <text x="178" y="478" textAnchor="middle" fill="#FDBA74" fontSize="13">
                  locked cameras only
                </text>
              </g>
            ) : null}

            <g>
              <rect x="724" y="430" width="180" height="62" fill="#111827" stroke="#9CA3AF" strokeWidth="2" />
              <text x="814" y="456" textAnchor="middle" fill="#E5E7EB" fontSize="16" fontWeight="700">
                VIDEO VILLAGE
              </text>
              <text x="814" y="478" textAnchor="middle" fill="#9CA3AF" fontSize="13">
                DP / gaffer review
              </text>
            </g>

            {hasGenerator ? (
              <g>
                <rect x="794" y="520" width="126" height="38" fill="#1F2937" stroke="#FACC15" strokeWidth="2" />
                <text x="857" y="545" textAnchor="middle" fill="#FEF3C7" fontSize="15" fontWeight="700">
                  GEN / DIM
                </text>
              </g>
            ) : null}
          </svg>
        </div>

        <div className="border border-card-border bg-[#0b0b0b] p-4">
          <h3 className="font-[family-name:var(--font-heading)] text-xs font-bold uppercase tracking-[0.16em] text-steel">
            Rig Priorities
          </h3>
          <ul className="mt-4 space-y-3 text-sm leading-6 text-chrome">
            <li>Lock product position first, then build backlight and edge separation around it.</li>
            <li>Keep camera line and protected second angles clear before FX or water work begins.</li>
            {hasWater ? <li>Water rig needs reset time, floor protection, and dry lens-control workflow.</li> : null}
            {hasPyro ? <li>Pyro/firearms setups stay locked, shielded, and pre-planned before live action.</li> : null}
            {hasGenerator ? <li>Generator and dimmer plan belongs with the gaffer before schedule lock.</li> : null}
          </ul>
        </div>
      </div>
    </DocSection>
  );
}

function GearBuild({ gear }: { gear: GearSuggestion[] }) {
  if (gear.length === 0) return null;

  return (
    <DocSection title="Gear Build">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {gear.map((item) => (
          <div key={item.id} className="border border-card-border bg-[#0b0b0b] p-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-[family-name:var(--font-heading)] text-sm font-bold uppercase leading-5 tracking-[0.12em] text-steel">
                {item.itemName}
              </h3>
              <span className="shrink-0 border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-muted">
                qty {item.quantity}
              </span>
            </div>
            <div className="mt-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-[#6DC3D6]">
              {labelize(item.category ?? item.status)}
            </div>
            {item.notes ? (
              <p className="mt-3 text-xs leading-5 text-chrome">{item.notes}</p>
            ) : null}
          </div>
        ))}
      </div>
    </DocSection>
  );
}

function ActionBoard({ actions }: { actions: PlanAction[] }) {
  if (actions.length === 0) return null;

  return (
    <DocSection title="DP / Gaffer Actions">
      <div className="grid gap-3 lg:grid-cols-2">
        {actions.slice(0, 10).map((action) => (
          <div key={action.id} className="border border-card-border bg-[#0b0b0b] p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h3 className="font-[family-name:var(--font-heading)] text-sm font-bold uppercase leading-5 tracking-[0.12em] text-steel">
                {action.title}
              </h3>
              <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted">
                {labelize(action.category)} · {labelize(action.status)}
              </span>
            </div>
            <p className="mt-3 text-xs leading-5 text-chrome">{action.detail}</p>
            {action.targetRole ? (
              <p className="mt-3 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-[#6DC3D6]">
                {action.targetRole}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </DocSection>
  );
}

export default function CinematographyPlanDocument({
  plan,
  brand,
}: {
  plan: CinematographyPlanDocumentData;
  brand: WorkspaceBrand;
}) {
  const current = plan.versions[0];
  const internal = plan.audience !== "client_safe";
  const images = referenceImages(plan.project.referenceItems);
  const gear = gearRows(plan, current);
  const actions = actionRows(plan, current);

  return (
    <article className="mx-auto max-w-6xl bg-black px-5 py-8 text-steel sm:px-8">
      <header className="border-b border-card-border pb-7">
        <BrandMark
          companyName={brand.companyName}
          logoUrl={brand.logoUrl}
          accentColor={brand.accentColor}
          size={28}
        />
        <div className="mt-5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.28em] text-[#6DC3D6]">
          Cinematography Plan
        </div>
        <h1 className="mt-3 font-[family-name:var(--font-heading)] text-3xl font-bold uppercase leading-none tracking-[0.06em] text-white sm:text-5xl">
          {plan.project.title}
        </h1>
        {plan.project.clientName ? (
          <p className="mt-2 font-[family-name:var(--font-heading)] text-sm uppercase tracking-[0.16em] text-chrome">
            {plan.project.clientName}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.2em]">
          <span className="border border-card-border px-2 py-1 text-chrome">
            v{plan.currentVersion}
          </span>
          <span className="border border-card-border px-2 py-1 text-chrome">
            {labelize(plan.status)}
          </span>
          {/* Internal handling classification, not something the recipient
              needs. Every public share hardcodes client_safe, so this chip
              told each client their own copy was "CLIENT SAFE". */}
          {internal ? (
            <span className="border border-card-border px-2 py-1 text-chrome">
              {labelize(plan.audience)}
            </span>
          ) : null}
          {plan.needsDpConfirmation ? (
            <span className="border border-amber-300/40 px-2 py-1 text-amber-200">
              needs DP confirmation
            </span>
          ) : null}
        </div>
      </header>

      {current ? (
        <>
          <LookReferenceFrames current={current} references={images} />
          <OverheadLightingPlan current={current} gear={gear} />
          {internal ? <GearBuild gear={gear} /> : null}
          {internal ? <ActionBoard actions={actions} /> : null}
          <PlanTextSection title="The Look" text={current.look} />
          <PlanTextSection title="Camera & Lensing" text={current.cameraAndLensing} />
          <PlanTextSection title="The Lighting" text={current.lighting} />
        </>
      ) : null}

      {internal && plan.notes.length > 0 ? (
        <DocSection title="Notes">
          <div className="space-y-3">
            {plan.notes.map((note) => (
              <div key={note.id} className="border-l border-card-border pl-3">
                <p className="text-sm leading-6 text-chrome">{note.body}</p>
                <p className="mt-1 font-[family-name:var(--font-mono,monospace)] text-[10px] text-muted">
                  {formatDate(note.createdAt)}
                </p>
              </div>
            ))}
          </div>
        </DocSection>
      ) : null}

      {plan.versions.length > 1 ? (
        <DocSection title="Version History">
          <div className="flex flex-wrap gap-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-muted">
            {plan.versions.map((version) => (
              <span key={version.version} className="border border-card-border px-2 py-1">
                v{version.version} · {formatDate(version.createdAt)}
              </span>
            ))}
          </div>
        </DocSection>
      ) : null}
    </article>
  );
}

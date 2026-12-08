/**
 * Brand Toolkit elements · blueprint-style SVG primitives, icons, logos,
 * hero camera, and the seven reference sheets that make up the Production
 * Engine Brand Toolkit V1.0.
 *
 * Source: Claude Design handoff bundle (production-engine/project/brand/*.jsx).
 * Ported pixel-for-pixel; copy adjusted to drop em dashes per CLAUDE.md.
 *
 * All-static, no client hooks. Each sheet passes its own `idPrefix` so
 * pattern/gradient/filter IDs do not collide across sheets on the same page.
 */
import type { ComponentType, ReactNode } from "react";
import { ProductionEngineMark, ProductionEngineIcon } from "@/components/marketing/ProductionEngineMark";

const FONT_HEADING = "var(--font-rajdhani), Rajdhani, sans-serif";
const FONT_MONO = "var(--font-jetbrains-mono), 'JetBrains Mono', ui-monospace, monospace";

// ──────────────────────────────────────────────────────────────────────
// Paper · vignette + grain + grid that sets the blueprint background.
// ──────────────────────────────────────────────────────────────────────
type Tone = "light" | "dark";

interface PaperProps {
  w: number;
  h: number;
  prefix?: string;
  tone?: Tone;
  children?: ReactNode;
}

function Paper({ w, h, prefix = "p", tone = "light", children }: PaperProps) {
  const base = tone === "light" ? "#dcd6c8" : "#0c0c0c";
  const mid = tone === "light" ? "#cfc8b7" : "#151515";
  const edge = tone === "light" ? "#9d937e" : "#040404";
  const ink = tone === "light" ? "#000" : "#fff";
  return (
    <g>
      <defs>
        <radialGradient id={`${prefix}-vig`} cx="50%" cy="50%" r="78%">
          <stop offset="0%" stopColor={base} />
          <stop offset="55%" stopColor={mid} />
          <stop offset="100%" stopColor={edge} />
        </radialGradient>
        <filter id={`${prefix}-grain`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.16" numOctaves={3} seed={5} />
          <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.2 0" />
        </filter>
        <pattern id={`${prefix}-grid`} x="0" y="0" width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M 32 0 L 0 0 0 32" fill="none" stroke={ink} strokeOpacity="0.07" strokeWidth="0.5" />
        </pattern>
        <pattern id={`${prefix}-fine`} x="0" y="0" width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M 8 0 L 0 0 0 8" fill="none" stroke={ink} strokeOpacity="0.04" strokeWidth="0.3" />
        </pattern>
      </defs>
      <rect width={w} height={h} fill={`url(#${prefix}-vig)`} />
      <rect width={w} height={h} fill={`url(#${prefix}-fine)`} />
      <rect width={w} height={h} fill={`url(#${prefix}-grid)`} />
      <rect width={w} height={h} filter={`url(#${prefix}-grain)`} opacity="0.8" />
      <ellipse cx={w * 0.06} cy={h * 0.95} rx={w * 0.18} ry={h * 0.08} fill="#000" opacity="0.09" />
      <ellipse cx={w * 0.94} cy={h * 0.06} rx={w * 0.14} ry={h * 0.06} fill="#000" opacity="0.06" />
      <ellipse cx={w * 0.5} cy={h * 0.5} rx={w * 0.5} ry={h * 0.45} fill="#7a6b50" opacity="0.05" />
      {children}
    </g>
  );
}

// ──────────────────────────────────────────────────────────────────────
// Pattern + filter helpers used by the hero camera blueprint.
// ──────────────────────────────────────────────────────────────────────
function RoughDef({ id, scale = 0.4, freq = 0.9, seed = 4 }: { id: string; scale?: number; freq?: number; seed?: number }) {
  return (
    <filter id={id}>
      <feTurbulence type="fractalNoise" baseFrequency={freq} numOctaves={2} seed={seed} />
      <feDisplacementMap in="SourceGraphic" scale={scale} />
    </filter>
  );
}

function HatchPattern({
  id,
  angle = -45,
  density = 2,
  ink = "#0a0a0a",
}: {
  id: string;
  angle?: number;
  density?: 1 | 2 | 3;
  ink?: string;
}) {
  const step = density === 1 ? 6 : density === 2 ? 4 : 2.5;
  const sw = density === 1 ? 0.5 : density === 2 ? 0.6 : 0.7;
  return (
    <pattern
      id={id}
      patternUnits="userSpaceOnUse"
      width="20"
      height="20"
      patternTransform={`rotate(${angle})`}
    >
      <line x1="0" y1="0" x2="0" y2="20" stroke={ink} strokeWidth={sw} />
      {density >= 2 && <line x1={step} y1="0" x2={step} y2="20" stroke={ink} strokeWidth={sw} />}
      {density >= 3 && <line x1={step * 2} y1="0" x2={step * 2} y2="20" stroke={ink} strokeWidth={sw} />}
    </pattern>
  );
}

function StipplePattern({ id, ink = "#0a0a0a", density = 2 }: { id: string; ink?: string; density?: 1 | 2 | 3 }) {
  const r = density === 1 ? 0.4 : density === 2 ? 0.6 : 0.9;
  return (
    <pattern id={id} patternUnits="userSpaceOnUse" width="5" height="5">
      <circle cx="2.5" cy="2.5" r={r} fill={ink} />
    </pattern>
  );
}

function DimLine({
  x1,
  y1,
  x2,
  y2,
  label,
  ink = "#0a0a0a",
  op = 0.5,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string;
  ink?: string;
  op?: number;
}) {
  const isHorizontal = Math.abs(y2 - y1) < Math.abs(x2 - x1);
  const tickSize = 4;
  return (
    <g stroke={ink} fill={ink} strokeOpacity={op} strokeWidth="0.5" fillOpacity={op}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} strokeDasharray="3 3" />
      {isHorizontal ? (
        <g>
          <line x1={x1} y1={y1 - tickSize} x2={x1} y2={y1 + tickSize} />
          <line x1={x2} y1={y2 - tickSize} x2={x2} y2={y2 + tickSize} />
        </g>
      ) : (
        <g>
          <line x1={x1 - tickSize} y1={y1} x2={x1 + tickSize} y2={y1} />
          <line x1={x2 - tickSize} y1={y2} x2={x2 + tickSize} y2={y2} />
        </g>
      )}
      {label && (
        <text
          x={(x1 + x2) / 2}
          y={(y1 + y2) / 2 - 4}
          style={{ fontFamily: FONT_HEADING }}
          fontSize="9"
          fontWeight="600"
          letterSpacing="2"
          textAnchor="middle"
          stroke="none"
        >
          {label}
        </text>
      )}
    </g>
  );
}

function Leader({
  x1,
  y1,
  x2,
  y2,
  label,
  num,
  ink = "#0a0a0a",
  op = 0.7,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string;
  num?: string;
  ink?: string;
  op?: number;
}) {
  return (
    <g stroke={ink} fill={ink} strokeOpacity={op} fillOpacity={op}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="0.6" fill="none" />
      <circle cx={x1} cy={y1} r="1.5" />
      {num && (
        <text
          x={x2 + 4}
          y={y2 + 4}
          style={{ fontFamily: FONT_HEADING }}
          fontSize="10"
          fontWeight="600"
          letterSpacing="1"
          stroke="none"
        >
          {num}
        </text>
      )}
      {label && (
        <text
          x={x2 + 14}
          y={y2 + 4}
          style={{ fontFamily: FONT_HEADING }}
          fontSize="9"
          fontWeight="500"
          letterSpacing="2"
          stroke="none"
        >
          {label}
        </text>
      )}
    </g>
  );
}

export function FilmStripBg({
  x,
  y,
  width,
  height,
  ink = "#0a0a0a",
  op = 0.7,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  ink?: string;
  op?: number;
}) {
  const perfH = 8;
  const perfW = 6;
  const gap = 4;
  const count = Math.floor(width / (perfW + gap));
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} fill="none" stroke={ink} strokeWidth="1" strokeOpacity={op} />
      <rect x={x} y={y} width={width} height={perfH + 6} fill="none" stroke={ink} strokeWidth="0.5" strokeOpacity={op * 0.7} />
      <rect
        x={x}
        y={y + height - perfH - 6}
        width={width}
        height={perfH + 6}
        fill="none"
        stroke={ink}
        strokeWidth="0.5"
        strokeOpacity={op * 0.7}
      />
      {Array.from({ length: count }).map((_, i) => (
        <g key={i}>
          <rect x={x + 4 + i * (perfW + gap)} y={y + 3} width={perfW} height={perfH} fill={ink} fillOpacity={op * 0.85} stroke="none" rx="1" />
          <rect
            x={x + 4 + i * (perfW + gap)}
            y={y + height - perfH - 3}
            width={perfW}
            height={perfH}
            fill={ink}
            fillOpacity={op * 0.85}
            stroke="none"
            rx="1"
          />
        </g>
      ))}
    </g>
  );
}

// ──────────────────────────────────────────────────────────────────────
// Line icons · 10 simplified blueprint icons on a 100x100 viewBox.
// ──────────────────────────────────────────────────────────────────────
interface IconProps {
  size?: number;
  ink?: string;
}

function IconBase({
  size = 64,
  ink = "#0a0a0a",
  children,
  sw = 1.6,
}: IconProps & { children: ReactNode; sw?: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size}>
      <g stroke={ink} fill="none" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </g>
    </svg>
  );
}

export function IconCameraTop({ size, ink = "#0a0a0a" }: IconProps) {
  return (
    <IconBase size={size} ink={ink}>
      <rect x="14" y="28" width="62" height="44" />
      <rect x="20" y="34" width="50" height="32" strokeWidth="1.1" />
      <circle cx="84" cy="50" r="9" />
      <circle cx="84" cy="50" r="4" />
      <line x1="76" y1="46" x2="76" y2="54" />
      <rect x="32" y="20" width="18" height="6" strokeWidth="1.1" />
      <circle cx="60" cy="42" r="2" strokeWidth="1.1" />
      <circle cx="66" cy="42" r="2" strokeWidth="1.1" />
      <circle cx="60" cy="58" r="2" strokeWidth="1.1" />
      <circle cx="66" cy="58" r="2" strokeWidth="1.1" />
    </IconBase>
  );
}

export function IconLensExploded({ size, ink = "#0a0a0a" }: IconProps) {
  return (
    <IconBase size={size} ink={ink}>
      <line x1="6" y1="50" x2="94" y2="50" strokeWidth="0.6" strokeDasharray="2 3" />
      <ellipse cx="14" cy="50" rx="6" ry="14" />
      <ellipse cx="32" cy="50" rx="5" ry="12" />
      <ellipse cx="48" cy="50" rx="4" ry="10" />
      <ellipse cx="62" cy="50" rx="5" ry="12" />
      <ellipse cx="80" cy="50" rx="6" ry="16" />
      <ellipse cx="80" cy="50" rx="3" ry="10" strokeWidth="1.1" />
    </IconBase>
  );
}

export function IconSensor({ size, ink = "#0a0a0a" }: IconProps) {
  return (
    <IconBase size={size} ink={ink}>
      <rect x="14" y="22" width="72" height="56" />
      <rect x="22" y="32" width="56" height="36" strokeWidth="1.1" />
      <rect x="28" y="38" width="44" height="24" strokeWidth="1" />
      <circle cx="20" cy="28" r="1.6" strokeWidth="1" />
      <circle cx="80" cy="28" r="1.6" strokeWidth="1" />
      <circle cx="20" cy="72" r="1.6" strokeWidth="1" />
      <circle cx="80" cy="72" r="1.6" strokeWidth="1" />
      <line x1="28" y1="38" x2="72" y2="62" strokeWidth="0.7" />
      <line x1="72" y1="38" x2="28" y2="62" strokeWidth="0.7" />
    </IconBase>
  );
}

export function IconFilmMag({ size, ink = "#0a0a0a" }: IconProps) {
  return (
    <IconBase size={size} ink={ink}>
      <rect x="12" y="22" width="76" height="56" rx="3" />
      <circle cx="32" cy="50" r="14" />
      <circle cx="32" cy="50" r="4" strokeWidth="1.1" />
      <circle cx="68" cy="50" r="14" />
      <circle cx="68" cy="50" r="4" strokeWidth="1.1" />
      {[0, 60, 120, 180, 240, 300].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return (
          <line
            key={deg}
            x1={32 + Math.cos(a) * 4}
            y1={50 + Math.sin(a) * 4}
            x2={32 + Math.cos(a) * 14}
            y2={50 + Math.sin(a) * 14}
            strokeWidth="0.8"
          />
        );
      })}
      {[0, 60, 120, 180, 240, 300].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return (
          <line
            key={`r${deg}`}
            x1={68 + Math.cos(a) * 4}
            y1={50 + Math.sin(a) * 4}
            x2={68 + Math.cos(a) * 14}
            y2={50 + Math.sin(a) * 14}
            strokeWidth="0.8"
          />
        );
      })}
      <line x1="46" y1="50" x2="54" y2="50" />
    </IconBase>
  );
}

export function IconSlate({ size, ink = "#0a0a0a" }: IconProps) {
  return (
    <IconBase size={size} ink={ink}>
      <rect x="12" y="38" width="76" height="44" />
      <path d="M 12 38 L 88 38 L 88 30 L 12 30 Z" />
      <path d="M 12 30 L 88 30" />
      <line x1="22" y1="30" x2="18" y2="38" strokeWidth="1.1" />
      <line x1="34" y1="30" x2="30" y2="38" strokeWidth="1.1" />
      <line x1="46" y1="30" x2="42" y2="38" strokeWidth="1.1" />
      <line x1="58" y1="30" x2="54" y2="38" strokeWidth="1.1" />
      <line x1="70" y1="30" x2="66" y2="38" strokeWidth="1.1" />
      <line x1="82" y1="30" x2="78" y2="38" strokeWidth="1.1" />
      <line x1="12" y1="52" x2="88" y2="52" strokeWidth="1" />
      <line x1="40" y1="52" x2="40" y2="82" strokeWidth="1" />
      <line x1="64" y1="52" x2="64" y2="82" strokeWidth="1" />
      <line x1="12" y1="68" x2="40" y2="68" strokeWidth="1" />
    </IconBase>
  );
}

export function IconFresnel({ size, ink = "#0a0a0a" }: IconProps) {
  return (
    <IconBase size={size} ink={ink}>
      <circle cx="50" cy="42" r="22" />
      <circle cx="50" cy="42" r="14" strokeWidth="1.1" />
      <circle cx="50" cy="42" r="9" strokeWidth="0.8" />
      <circle cx="50" cy="42" r="4" strokeWidth="0.8" />
      <line x1="28" y1="28" x2="20" y2="22" strokeWidth="1.4" />
      <line x1="72" y1="28" x2="80" y2="22" strokeWidth="1.4" />
      <line x1="28" y1="56" x2="20" y2="62" strokeWidth="1.4" />
      <line x1="72" y1="56" x2="80" y2="62" strokeWidth="1.4" />
      <path d="M 30 42 L 22 56 L 22 76" strokeWidth="1.4" />
      <path d="M 70 42 L 78 56 L 78 76" strokeWidth="1.4" />
      <line x1="22" y1="76" x2="78" y2="76" />
      <line x1="50" y1="76" x2="50" y2="86" strokeWidth="1.4" />
    </IconBase>
  );
}

export function IconChair({ size, ink = "#0a0a0a" }: IconProps) {
  return (
    <IconBase size={size} ink={ink}>
      <rect x="22" y="22" width="56" height="14" />
      <line x1="22" y1="29" x2="78" y2="29" strokeWidth="0.7" />
      <rect x="22" y="46" width="56" height="8" />
      <line x1="24" y1="36" x2="24" y2="46" strokeWidth="1.4" />
      <line x1="76" y1="36" x2="76" y2="46" strokeWidth="1.4" />
      <line x1="24" y1="54" x2="14" y2="84" strokeWidth="1.4" />
      <line x1="76" y1="54" x2="86" y2="84" strokeWidth="1.4" />
      <line x1="24" y1="84" x2="76" y2="54" strokeWidth="1.4" />
      <line x1="76" y1="84" x2="24" y2="54" strokeWidth="1.4" />
      <line x1="10" y1="84" x2="20" y2="84" />
      <line x1="80" y1="84" x2="90" y2="84" />
    </IconBase>
  );
}

export function IconStoryboard({ size, ink = "#0a0a0a" }: IconProps) {
  return (
    <IconBase size={size} ink={ink}>
      <rect x="12" y="22" width="76" height="44" />
      <path d="M 14 60 L 30 38 L 44 52 L 60 30 L 86 60" strokeWidth="1.1" />
      <circle cx="68" cy="34" r="4" strokeWidth="1.1" />
      <rect x="12" y="70" width="76" height="12" strokeWidth="1.1" />
      <line x1="18" y1="76" x2="48" y2="76" strokeWidth="0.7" />
      <line x1="18" y1="80" x2="40" y2="80" strokeWidth="0.7" />
      <circle cx="14" cy="22" r="0.8" fill={ink} />
      <circle cx="86" cy="22" r="0.8" fill={ink} />
    </IconBase>
  );
}

export function IconFilmstrip({ size, ink = "#0a0a0a" }: IconProps) {
  return (
    <IconBase size={size} ink={ink}>
      <rect x="14" y="20" width="72" height="60" />
      <line x1="14" y1="32" x2="86" y2="32" />
      <line x1="14" y1="68" x2="86" y2="68" />
      <rect x="22" y="38" width="20" height="24" strokeWidth="1" />
      <rect x="44" y="38" width="20" height="24" strokeWidth="1" />
      <rect x="66" y="38" width="14" height="24" strokeWidth="1" />
      {[20, 30, 40, 50, 60, 70, 80].map((x) => (
        <g key={x}>
          <rect x={x - 2} y="24" width="4" height="4" strokeWidth="0.7" />
          <rect x={x - 2} y="72" width="4" height="4" strokeWidth="0.7" />
        </g>
      ))}
    </IconBase>
  );
}

// ──────────────────────────────────────────────────────────────────────
// Logo lockups · inline <g> groups for compositing inside parent SVG.
// Logo lockups share the current PE monogram.
// ──────────────────────────────────────────────────────────────────────
export function PrimaryLogo({ x = 0, y = 0, ink = "#0a0a0a" }: { x?: number; y?: number; ink?: string }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <g transform="translate(20, 20) scale(1.8)">
        <ProductionEngineMark ink={ink} />
      </g>
      <line x1="240" y1="20" x2="240" y2="200" stroke={ink} strokeWidth="0.9" opacity="0.55" />
      <g style={{ fontFamily: FONT_HEADING }} fontWeight="700" letterSpacing="6" fill={ink}>
        <text x="270" y="105" fontSize="68">
          PRODUCTION
        </text>
        <text x="270" y="180" fontSize="68">
          ENGINE
        </text>
      </g>
    </g>
  );
}

function StackedLogo({ x = 0, y = 0, ink = "#0a0a0a" }: { x?: number; y?: number; ink?: string }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <g transform="translate(150, 0) scale(1.6)">
        <ProductionEngineMark ink={ink} />
      </g>
      <line x1="80" y1="200" x2="380" y2="200" stroke={ink} strokeWidth="0.9" opacity="0.55" />
      <g style={{ fontFamily: FONT_HEADING }} fontWeight="700" letterSpacing="6" fill={ink} textAnchor="middle">
        <text x="230" y="270" fontSize="56">
          PRODUCTION
        </text>
        <text x="230" y="330" fontSize="56">
          ENGINE
        </text>
      </g>
    </g>
  );
}

function WordmarkOnly({ x = 0, y = 0, ink = "#0a0a0a" }: { x?: number; y?: number; ink?: string }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <g style={{ fontFamily: FONT_HEADING }} fontWeight="700" letterSpacing="6" fill={ink} textAnchor="middle">
        <text x="330" y="80" fontSize="68">
          PRODUCTION
        </text>
        <text x="330" y="155" fontSize="68">
          ENGINE
        </text>
      </g>
    </g>
  );
}

// ──────────────────────────────────────────────────────────────────────
// HeroCameraInline · 3/4 view engraved cinema camera, light tone.
// Lives inline (no nested <svg>) so it composites into parent sheets.
// `idPrefix` keeps pattern/filter IDs unique across multiple instances.
// ──────────────────────────────────────────────────────────────────────
interface HeroCameraInlineProps {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  ink?: string;
  showCallouts?: boolean;
  showDims?: boolean;
  showFig?: boolean;
  idPrefix?: string;
}

export function HeroCameraInline({
  x = 0,
  y = 0,
  w = 900,
  h = 700,
  ink = "#0a0a0a",
  showCallouts = true,
  showDims = true,
  showFig = true,
  idPrefix = "hc",
}: HeroCameraInlineProps) {
  const cx = w / 2;
  const cy = h / 2;
  const cross = ink === "#0a0a0a" ? "#fff" : "#000";
  return (
    <g transform={`translate(${x}, ${y})`}>
      <defs>
        <RoughDef id={`${idPrefix}-rough`} scale={0.4} freq={0.9} seed={3} />
        <HatchPattern id={`${idPrefix}-hatch`} angle={-45} density={2} ink={ink} />
        <HatchPattern id={`${idPrefix}-hatch-tight`} angle={-45} density={3} ink={ink} />
        <HatchPattern id={`${idPrefix}-hatch-cross`} angle={45} density={2} ink={ink} />
        <StipplePattern id={`${idPrefix}-stipple`} ink={ink} density={2} />
      </defs>

      <g stroke={ink} strokeWidth="0.4" opacity="0.25" strokeDasharray="2 5">
        <line x1={cx} y1={60} x2={cx} y2={h - 60} />
        <line x1={60} y1={cy} x2={w - 60} y2={cy} />
      </g>

      <g filter={`url(#${idPrefix}-rough)`} stroke={ink} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g>
          <path
            d={`M ${cx - 200} ${cy - 130} L ${cx + 100} ${cy - 130} L ${cx + 130} ${cy - 100} L ${cx + 130} ${cy + 130} L ${cx - 170} ${cy + 130} L ${cx - 200} ${cy + 100} Z`}
            strokeWidth="2.4"
            fill="rgba(0,0,0,0.04)"
          />
          <line x1={cx - 200} y1={cy - 130} x2={cx - 200} y2={cy + 100} strokeWidth="1.6" />
          <line x1={cx - 200} y1={cy + 100} x2={cx - 170} y2={cy + 130} strokeWidth="1.6" />
          <path d={`M ${cx - 200} ${cy - 130} L ${cx - 170} ${cy - 100} L ${cx + 130} ${cy - 100}`} strokeWidth="1.4" />
          <line x1={cx - 170} y1={cy - 100} x2={cx - 170} y2={cy + 130} strokeWidth="0.9" opacity="0.7" />
        </g>

        <g>
          <rect x={cx - 150} y={cy - 60} width="120" height="80" strokeWidth="1.4" fill="rgba(0,0,0,0.06)" />
          <rect x={cx - 144} y={cy - 54} width="108" height="68" strokeWidth="0.6" opacity="0.6" />
          <rect x={cx - 144} y={cy - 54} width="108" height="68" fill={`url(#${idPrefix}-hatch)`} opacity="0.35" />
        </g>

        <g>
          <circle cx={cx + 40} cy={cy - 60} r="22" strokeWidth="1.4" fill="rgba(0,0,0,0.06)" />
          <circle cx={cx + 40} cy={cy - 60} r="16" strokeWidth="0.7" opacity="0.7" />
          <circle cx={cx + 40} cy={cy - 60} r="3" fill={ink} />
          {Array.from({ length: 12 }).map((_, i) => {
            const a = (i / 12) * Math.PI * 2;
            return (
              <line
                key={i}
                x1={cx + 40 + Math.cos(a) * 18}
                y1={cy - 60 + Math.sin(a) * 18}
                x2={cx + 40 + Math.cos(a) * 22}
                y2={cy - 60 + Math.sin(a) * 22}
                strokeWidth="0.6"
                opacity="0.7"
              />
            );
          })}
          <line x1={cx + 40} y1={cy - 60} x2={cx + 40} y2={cy - 76} strokeWidth="1.2" />
        </g>

        <g>
          {[0, 14, 28, 42].map((dx, i) => (
            <g key={i}>
              <circle cx={cx + 6 + dx} cy={cy + 8} r="4" strokeWidth="0.9" fill="rgba(0,0,0,0.06)" />
              <circle cx={cx + 6 + dx} cy={cy + 8} r="1.5" fill={ink} />
            </g>
          ))}
          <rect x={cx + 0} y={cy + 30} width="58" height="14" strokeWidth="0.8" fill="rgba(0,0,0,0.04)" />
          <rect x={cx + 0} y={cy + 30} width="58" height="14" fill={`url(#${idPrefix}-hatch)`} opacity="0.3" />
        </g>

        <g>
          <rect x={cx - 150} y={cy + 50} width="160" height="60" strokeWidth="1.2" fill="rgba(0,0,0,0.04)" />
          <rect x={cx - 150} y={cy + 50} width="160" height="60" fill={`url(#${idPrefix}-hatch-cross)`} opacity="0.18" />
          {[0, 1, 2, 3].map((i) => (
            <g key={i}>
              <circle cx={cx - 130 + i * 38} cy={cy + 80} r="8" strokeWidth="1" fill="rgba(0,0,0,0.08)" />
              <circle cx={cx - 130 + i * 38} cy={cy + 80} r="4" strokeWidth="0.6" />
              <circle cx={cx - 130 + i * 38} cy={cy + 80} r="1" fill={ink} />
            </g>
          ))}
        </g>

        <path
          d={`M ${cx + 100} ${cy - 130} L ${cx + 130} ${cy - 100} L ${cx + 130} ${cy + 130} L ${cx + 100} ${cy + 130} Z`}
          fill={`url(#${idPrefix}-hatch-tight)`}
          opacity="0.55"
          stroke={ink}
          strokeWidth="1.2"
        />

        <g>
          <path
            d={`M ${cx - 180} ${cy - 130} L ${cx - 180} ${cy - 175} L ${cx + 80} ${cy - 175} L ${cx + 80} ${cy - 130}`}
            strokeWidth="2"
            fill="rgba(0,0,0,0.05)"
          />
          <path
            d={`M ${cx - 180} ${cy - 175} L ${cx - 150} ${cy - 200} L ${cx + 110} ${cy - 200} L ${cx + 80} ${cy - 175}`}
            strokeWidth="1.6"
            fill="rgba(0,0,0,0.08)"
          />
          {Array.from({ length: 18 }).map((_, i) => (
            <line key={i} x1={cx - 170 + i * 14} y1={cy - 195} x2={cx - 170 + i * 14} y2={cy - 180} strokeWidth="0.5" opacity="0.6" />
          ))}
          <rect x={cx + 30} y={cy - 198} width="50" height="10" strokeWidth="1" fill="rgba(0,0,0,0.1)" />
          <line x1={cx + 35} y1={cy - 193} x2={cx + 75} y2={cy - 193} strokeWidth="0.5" opacity="0.7" />
        </g>

        <g transform={`translate(${cx - 270}, ${cy - 10})`}>
          <rect x="-30" y="-110" width="60" height="220" strokeWidth="1.6" fill="rgba(0,0,0,0.06)" />
          <rect x="-22" y="-100" width="44" height="200" strokeWidth="0.7" opacity="0.6" />
          <ellipse cx="0" cy="0" rx="100" ry="100" strokeWidth="2.4" fill="rgba(0,0,0,0.04)" />
          <ellipse cx="0" cy="0" rx="92" ry="92" strokeWidth="0.8" opacity="0.6" />
          <ellipse cx="0" cy="0" rx="76" ry="76" strokeWidth="1.2" />
          <ellipse cx="0" cy="0" rx="58" ry="58" strokeWidth="0.9" opacity="0.7" />
          <ellipse cx="0" cy="0" rx="40" ry="40" strokeWidth="1.4" fill="rgba(0,0,0,0.12)" />
          <ellipse cx="0" cy="0" rx="28" ry="28" strokeWidth="0.7" opacity="0.7" />
          <ellipse cx="0" cy="0" rx="40" ry="40" fill={`url(#${idPrefix}-stipple)`} opacity="0.4" />
          <path d="M -16 -20 Q 0 -34 18 -22" strokeWidth="1.2" />
          <path d="M -10 14 Q 0 22 12 14" strokeWidth="0.8" opacity="0.6" />
          {Array.from({ length: 64 }).map((_, i) => {
            const a = (i / 64) * Math.PI * 2;
            return (
              <line
                key={i}
                x1={Math.cos(a) * 92}
                y1={Math.sin(a) * 92}
                x2={Math.cos(a) * 100}
                y2={Math.sin(a) * 100}
                strokeWidth="0.45"
                opacity="0.7"
              />
            );
          })}
          {Array.from({ length: 12 }).map((_, i) => {
            const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
            return (
              <line
                key={i}
                x1={Math.cos(a) * 76}
                y1={Math.sin(a) * 76}
                x2={Math.cos(a) * 84}
                y2={Math.sin(a) * 84}
                strokeWidth="0.7"
              />
            );
          })}
        </g>

        <g>
          <rect x={cx - 200} y={cy - 30} width="30" height="60" strokeWidth="1.4" fill="rgba(0,0,0,0.06)" />
          <line x1={cx - 200} y1={cy - 20} x2={cx - 170} y2={cy - 20} strokeWidth="0.5" opacity="0.6" />
          <line x1={cx - 200} y1={cy + 20} x2={cx - 170} y2={cy + 20} strokeWidth="0.5" opacity="0.6" />
        </g>

        {(
          [
            [cx - 195, cy - 125],
            [cx + 95, cy - 125],
            [cx - 195, cy + 125],
            [cx + 95, cy + 125],
            [cx + 125, cy - 95],
            [cx + 125, cy + 125],
          ] as const
        ).map(([bx, by], i) => (
          <g key={i}>
            <circle cx={bx} cy={by} r="5" strokeWidth="0.9" fill="rgba(0,0,0,0.08)" />
            <circle cx={bx} cy={by} r="2" fill={ink} />
            <line x1={bx - 3} y1={by} x2={bx + 3} y2={by} strokeWidth="0.6" stroke={cross} opacity="0.6" />
          </g>
        ))}

        <g>
          {Array.from({ length: 8 }).map((_, i) => (
            <line key={i} x1={cx - 60 + i * 9} y1={cy - 110} x2={cx - 60 + i * 9} y2={cy - 80} strokeWidth="0.8" opacity="0.7" />
          ))}
        </g>

        <g>
          <rect x={cx - 200} y={cy - 168} width="60" height="40" strokeWidth="1.4" fill="rgba(0,0,0,0.06)" />
          <ellipse cx={cx - 170} cy={cy - 148} rx="15" ry="12" strokeWidth="1" fill="rgba(0,0,0,0.1)" />
          <ellipse cx={cx - 170} cy={cy - 148} rx="9" ry="7" strokeWidth="0.5" opacity="0.6" />
        </g>

        <g>
          <rect x={cx + 130} y={cy - 80} width="40" height="100" strokeWidth="1.4" fill="rgba(0,0,0,0.06)" />
          <line x1={cx + 130} y1={cy - 60} x2={cx + 170} y2={cy - 60} strokeWidth="0.5" opacity="0.6" />
          <line x1={cx + 130} y1={cy - 40} x2={cx + 170} y2={cy - 40} strokeWidth="0.5" opacity="0.6" />
          <line x1={cx + 130} y1={cy - 20} x2={cx + 170} y2={cy - 20} strokeWidth="0.5" opacity="0.6" />
          <text
            x={cx + 150}
            y={cy}
            style={{ fontFamily: FONT_HEADING }}
            fontSize="9"
            fontWeight="700"
            textAnchor="middle"
            stroke="none"
            fill={ink}
            opacity="0.7"
          >
            14.4V
          </text>
        </g>

        <g>
          <rect x={cx - 130} y={cy + 130} width="200" height="14" strokeWidth="1.2" fill="rgba(0,0,0,0.07)" />
          <circle cx={cx - 30} cy={cy + 137} r="3" strokeWidth="0.7" fill={ink} fillOpacity="0.5" />
          {[-100, -60, 20, 60].map((dx, i) => (
            <line key={i} x1={cx + dx} y1={cy + 132} x2={cx + dx} y2={cy + 142} strokeWidth="0.6" opacity="0.6" />
          ))}
        </g>
      </g>

      {showCallouts && (
        <g style={{ fontFamily: FONT_HEADING }} fontWeight="600" fill={ink} opacity="0.75">
          <Leader x1={cx - 270} y1={cy - 100} x2={cx - 380} y2={cy - 220} num="01" label="OPTICS ASSY." ink={ink} />
          <Leader x1={cx - 170} y1={cy - 190} x2={cx - 60} y2={cy - 250} num="02" label="HANDLE / SHOE" ink={ink} />
          <Leader x1={cx + 150} y1={cy + 30} x2={cx + 250} y2={cy + 90} num="03" label="POWER CELL" ink={ink} />
          <Leader x1={cx - 90} y1={cy - 20} x2={cx - 280} y2={cy + 220} num="04" label="MONITOR / VF" ink={ink} />
          <Leader x1={cx - 70} y1={cy + 80} x2={cx + 80} y2={cy + 230} num="05" label="I/O PORT BAY" ink={ink} />
        </g>
      )}

      {showDims && (
        <g>
          <DimLine x1={cx - 370} y1={cy + 280} x2={cx + 170} y2={cy + 280} label="382 MM" ink={ink} />
          <DimLine x1={cx - 430} y1={cy - 130} x2={cx - 430} y2={cy + 130} label="240 MM" ink={ink} />
        </g>
      )}

      {showFig && (
        <g style={{ fontFamily: FONT_HEADING }} fill={ink} opacity="0.7">
          <text x={cx} y={h - 20} fontSize="11" fontWeight="600" textAnchor="middle" letterSpacing="6">
            FIG. 01 · CINEMA CAMERA, 3/4 ISOMETRIC · DWG. PE-CAM-001
          </text>
        </g>
      )}
    </g>
  );
}

// ──────────────────────────────────────────────────────────────────────
// Sheet shell · paper background, border, header/footer, anchored by id.
// ──────────────────────────────────────────────────────────────────────
interface SheetProps {
  w: number;
  h: number;
  tone?: Tone;
  id: string;
  label: string;
  sheet: string;
  children?: ReactNode;
}

function Sheet({ w, h, tone = "light", id, label, sheet, children }: SheetProps) {
  const ink = tone === "light" ? "#0a0a0a" : "#f0ebdd";
  return (
    <div className={`sheet sheet-${tone}`} id={id}>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet">
        <Paper w={w} h={h} prefix={id} tone={tone}>
          <rect x="40" y="40" width={w - 80} height={h - 80} fill="none" stroke={ink} strokeWidth="0.8" opacity="0.6" />
          <rect
            x="52"
            y="52"
            width={w - 104}
            height={h - 104}
            fill="none"
            stroke={ink}
            strokeWidth="0.4"
            opacity="0.4"
            strokeDasharray="2 4"
          />
          <g style={{ fontFamily: FONT_HEADING }} fill={ink} opacity="0.75">
            <text x="60" y="32" fontSize="11" fontWeight="600" letterSpacing="6">
              {label}
            </text>
            <text x={w - 60} y="32" fontSize="11" fontWeight="600" letterSpacing="6" textAnchor="end">
              {sheet}
            </text>
          </g>
          <g style={{ fontFamily: FONT_HEADING }} fill={ink} opacity="0.55">
            <text x="60" y={h - 22} fontSize="10" fontWeight="500" letterSpacing="5">
              PRODUCTION ENGINE / BRAND TOOLKIT V1.0
            </text>
            <text x={w - 60} y={h - 22} fontSize="10" fontWeight="500" letterSpacing="5" textAnchor="end">
              PRODUCTION ENGINE
            </text>
          </g>
          {children}
        </Paper>
      </svg>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────
// SHEET 01 · COVER
// ──────────────────────────────────────────────────────────────────────
export function CoverSheet() {
  const w = 1600;
  const h = 1100;
  return (
    <Sheet w={w} h={h} tone="light" id="cover" label="SHEET 01 · COVER" sheet="DOC. PE-BR-001 · REV. A">
      <text
        x={w / 2}
        y="110"
        style={{ fontFamily: FONT_HEADING }}
        fontSize="14"
        fontWeight="600"
        letterSpacing="14"
        textAnchor="middle"
        fill="#0a0a0a"
        opacity="0.65"
      >
        BRAND TOOLKIT · V1.0 · ISSUE 04 · 2026
      </text>
      <g transform={`translate(${w / 2 - 450}, 150)`}>
        <HeroCameraInline w={900} h={620} showCallouts showDims showFig={false} idPrefix="cov" />
      </g>
      <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a" textAnchor="middle">
        <text x={w / 2} y="870" fontSize="100" fontWeight="700" letterSpacing="14">
          PRODUCTION ENGINE
        </text>
        <text x={w / 2} y="920" fontSize="14" fontWeight="500" letterSpacing="22" opacity="0.7">
          POWERING COMMERCIAL FILM &amp; PHOTO PRODUCTIONS
        </text>
        <text x={w / 2} y="970" fontSize="11" fontWeight="500" letterSpacing="8" opacity="0.55">
          PRODUCTION OPERATIONS, MADE VISIBLE
        </text>
      </g>
    </Sheet>
  );
}

// ──────────────────────────────────────────────────────────────────────
// SHEET 02 · LOGO LOCKUPS
// ──────────────────────────────────────────────────────────────────────
export function LogoSheet() {
  const w = 1600;
  const h = 1100;
  return (
    <Sheet w={w} h={h} tone="light" id="logos" label="SHEET 02 · LOGO LOCKUPS" sheet="DWG. PE-BR-002">
      <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a">
        <text x="80" y="100" fontSize="40" fontWeight="700" letterSpacing="6">
          LOGO LOCKUPS
        </text>
        <text x="80" y="130" fontSize="12" fontWeight="500" letterSpacing="6" opacity="0.65">
          PRIMARY · STACKED · WORDMARK · MARK
        </text>
      </g>

      <g transform="translate(80, 220)">
        <text
          style={{ fontFamily: FONT_HEADING }}
          fontSize="11"
          fontWeight="600"
          letterSpacing="5"
          opacity="0.6"
          fill="#0a0a0a"
          y="-12"
        >
          A · PRIMARY HORIZONTAL · 1080×220
        </text>
        <rect width="1440" height="280" fill="none" stroke="#0a0a0a" strokeOpacity="0.3" strokeDasharray="3 4" />
        <PrimaryLogo x={170} y={30} ink="#0a0a0a" />
      </g>

      <g transform="translate(80, 600)">
        <text
          style={{ fontFamily: FONT_HEADING }}
          fontSize="11"
          fontWeight="600"
          letterSpacing="5"
          opacity="0.6"
          fill="#0a0a0a"
          y="-12"
        >
          B · STACKED · USE WHEN HEIGHT &gt; WIDTH
        </text>
        <rect width="700" height="420" fill="none" stroke="#0a0a0a" strokeOpacity="0.3" strokeDasharray="3 4" />
        <StackedLogo x={120} y={30} ink="#0a0a0a" />
      </g>

      <g transform="translate(820, 600)">
        <text
          style={{ fontFamily: FONT_HEADING }}
          fontSize="11"
          fontWeight="600"
          letterSpacing="5"
          opacity="0.6"
          fill="#0a0a0a"
          y="-12"
        >
          C · WORDMARK ONLY · ANY SCALE
        </text>
        <rect width="700" height="200" fill="none" stroke="#0a0a0a" strokeOpacity="0.3" strokeDasharray="3 4" />
        <WordmarkOnly x={20} y={20} ink="#0a0a0a" />
      </g>

      <g transform="translate(820, 860)">
        <text
          style={{ fontFamily: FONT_HEADING }}
          fontSize="11"
          fontWeight="600"
          letterSpacing="5"
          opacity="0.6"
          fill="#0a0a0a"
          y="-12"
        >
          D · MARK ONLY · APP / FAVICON
        </text>
        <rect width="700" height="160" fill="none" stroke="#0a0a0a" strokeOpacity="0.3" strokeDasharray="3 4" />
        <g transform="translate(290, 20)">
          <ProductionEngineIcon size={120} ink="#0a0a0a" />
        </g>
      </g>
    </Sheet>
  );
}

// ──────────────────────────────────────────────────────────────────────
// SHEET 03 · ICON LIBRARY
// ──────────────────────────────────────────────────────────────────────
export function IconSheet() {
  const w = 1600;
  const h = 1100;
  const icons: ReadonlyArray<readonly [ComponentType<IconProps>, string]> = [
    [IconCameraTop, "CAMERA / TOP"],
    [IconLensExploded, "LENS / EXPLODED"],
    [IconSensor, "SENSOR / GATE"],
    [IconFilmMag, "FILM MAGAZINE"],
    [IconSlate, "SLATE / CLAPPER"],
    [IconFresnel, "FRESNEL LIGHT"],
    [IconChair, "DIRECTOR'S CHAIR"],
    [IconStoryboard, "STORYBOARD"],
    [IconFilmstrip, "FILMSTRIP"],
  ];
  return (
    <Sheet w={w} h={h} tone="light" id="icons" label="SHEET 03 · ICON LIBRARY" sheet="DWG. PE-BR-003">
      <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a">
        <text x="80" y="100" fontSize="40" fontWeight="700" letterSpacing="6">
          ICON SET · TIER B
        </text>
        <text x="80" y="130" fontSize="12" fontWeight="500" letterSpacing="6" opacity="0.65">
          SIMPLIFIED LINE · UI / NAVIGATION / DOCS · 100×100 GRID
        </text>
      </g>

      {icons.map(([Icon, label], i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        const x = 90 + col * 290;
        const y = 200 + row * 380;
        return (
          <g key={label} transform={`translate(${x}, ${y})`}>
            <rect width="240" height="240" fill="none" stroke="#0a0a0a" strokeOpacity="0.4" strokeWidth="0.7" />
            <rect x="6" y="6" width="228" height="228" fill="none" stroke="#0a0a0a" strokeOpacity="0.2" strokeDasharray="2 3" />
            <line x1="120" y1="6" x2="120" y2="234" stroke="#0a0a0a" strokeOpacity="0.15" strokeDasharray="1 3" />
            <line x1="6" y1="120" x2="234" y2="120" stroke="#0a0a0a" strokeOpacity="0.15" strokeDasharray="1 3" />
            <g transform="translate(40, 30)">
              <Icon size={160} ink="#0a0a0a" />
            </g>
            <text
              x="120"
              y="280"
              style={{ fontFamily: FONT_HEADING }}
              fontSize="13"
              fontWeight="600"
              letterSpacing="5"
              textAnchor="middle"
              fill="#0a0a0a"
              opacity="0.8"
            >
              {label}
            </text>
            <text
              x="120"
              y="300"
              style={{ fontFamily: FONT_HEADING }}
              fontSize="9"
              fontWeight="500"
              letterSpacing="4"
              textAnchor="middle"
              fill="#0a0a0a"
              opacity="0.5"
            >
              {`PE-IC-${String(i + 1).padStart(2, "0")}`}
            </text>
          </g>
        );
      })}
    </Sheet>
  );
}

// ──────────────────────────────────────────────────────────────────────
// SHEET 04 · COLOR & TYPE
// ──────────────────────────────────────────────────────────────────────
export function ColorTypeSheet() {
  const w = 1600;
  const h = 1080;
  const colors = [
    { name: "PE-N-00 BLACKLINE", hex: "#0A0A0A", role: "INK · primary mark" },
    { name: "PE-N-10 GRAPHITE", hex: "#2A2722", role: "deep shadow" },
    { name: "PE-N-30 IRON", hex: "#5C5446", role: "secondary text" },
    { name: "PE-N-50 ASH", hex: "#8A8170", role: "rules / dividers" },
    { name: "PE-N-70 LINEN", hex: "#C8BFAB", role: "tints" },
    { name: "PE-N-85 BOND", hex: "#DCD6C8", role: "PAPER · primary" },
    { name: "PE-N-92 SLEEVE", hex: "#EAE3D2", role: "highlight" },
    { name: "PE-N-99 MIDNIGHT", hex: "#0C0C0C", role: "dark surface" },
  ];
  return (
    <Sheet w={w} h={h} tone="light" id="color-type" label="SHEET 04 · COLOR &amp; TYPE" sheet="DWG. PE-BR-004">
      <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a">
        <text x="80" y="100" fontSize="40" fontWeight="700" letterSpacing="6">
          PIGMENT &amp; PRESS
        </text>
        <text x="80" y="130" fontSize="12" fontWeight="500" letterSpacing="6" opacity="0.65">
          8-STOP NEUTRAL SCALE · NO ACCENT · TYPESET IN RAJDHANI / JETBRAINS MONO
        </text>
      </g>

      <text
        x="80"
        y="200"
        style={{ fontFamily: FONT_HEADING }}
        fontSize="12"
        fontWeight="600"
        letterSpacing="5"
        fill="#0a0a0a"
        opacity="0.65"
      >
        A · NEUTRAL SCALE
      </text>
      <g transform="translate(80, 220)">
        {colors.map((c, i) => {
          const col = i % 4;
          const row = Math.floor(i / 4);
          const x = col * 175;
          const y = row * 250;
          const onDark = ["#0A0A0A", "#0C0C0C", "#2A2722"].includes(c.hex);
          return (
            <g key={c.name} transform={`translate(${x}, ${y})`}>
              <rect width="155" height="155" fill={c.hex} stroke="#0a0a0a" strokeOpacity="0.4" strokeWidth="0.6" />
              <rect
                x="6"
                y="6"
                width="143"
                height="143"
                fill="none"
                stroke={onDark ? "#dcd6c8" : "#0a0a0a"}
                strokeOpacity="0.3"
                strokeDasharray="2 3"
              />
              <text style={{ fontFamily: FONT_HEADING }} fontSize="11" fontWeight="600" letterSpacing="3" y="178" fill="#0a0a0a">
                {c.name}
              </text>
              <text style={{ fontFamily: FONT_MONO }} fontSize="10" letterSpacing="1" y="196" fill="#0a0a0a" opacity="0.7">
                {c.hex}
              </text>
              <text
                style={{ fontFamily: FONT_HEADING }}
                fontSize="9"
                fontWeight="500"
                letterSpacing="3"
                y="214"
                fill="#0a0a0a"
                opacity="0.6"
              >
                {c.role}
              </text>
            </g>
          );
        })}
      </g>

      <text
        x="820"
        y="200"
        style={{ fontFamily: FONT_HEADING }}
        fontSize="12"
        fontWeight="600"
        letterSpacing="5"
        fill="#0a0a0a"
        opacity="0.65"
      >
        B · TYPE SYSTEM
      </text>
      <g transform="translate(820, 290)">
        <text style={{ fontFamily: FONT_HEADING }} fontSize="82" fontWeight="700" letterSpacing="4" fill="#0a0a0a">
          Aa Bb 01
        </text>
        <text style={{ fontFamily: FONT_HEADING }} fontSize="11" fontWeight="500" letterSpacing="5" y="30" fill="#0a0a0a" opacity="0.7">
          DISPLAY · RAJDHANI BOLD · TRACK 4-8
        </text>
        <line x1="0" y1="45" x2="660" y2="45" stroke="#0a0a0a" strokeOpacity="0.4" />

        <text y="110" style={{ fontFamily: FONT_HEADING }} fontSize="36" fontWeight="600" letterSpacing="4" fill="#0a0a0a">
          PRODUCTION SCHEDULE / DAY 04
        </text>
        <text y="138" style={{ fontFamily: FONT_HEADING }} fontSize="11" fontWeight="500" letterSpacing="5" fill="#0a0a0a" opacity="0.7">
          HEADING · RAJDHANI SEMIBOLD · TRACK 4
        </text>
        <line x1="0" y1="152" x2="660" y2="152" stroke="#0a0a0a" strokeOpacity="0.4" />

        <text y="195" style={{ fontFamily: FONT_HEADING }} fontSize="20" fontWeight="500" fill="#0a0a0a">
          <tspan x="0">Production Engine is the operating system for commercial</tspan>
          <tspan x="0" dy="28">film and photo productions. Built like a camera, run like a</tspan>
          <tspan x="0" dy="28">machine, drawn like a blueprint.</tspan>
        </text>
        <text y="305" style={{ fontFamily: FONT_HEADING }} fontSize="11" fontWeight="500" letterSpacing="5" fill="#0a0a0a" opacity="0.7">
          BODY · RAJDHANI MEDIUM · 20/28
        </text>
        <line x1="0" y1="320" x2="660" y2="320" stroke="#0a0a0a" strokeOpacity="0.4" />

        <text y="360" style={{ fontFamily: FONT_MONO }} fontSize="13" fill="#0a0a0a">
          <tspan x="0">PE-CAM-001 · DWG REV A · 2026.04</tspan>
          <tspan x="0" dy="22">CALL TIME 04:30 · WRAP 18:00 · SCENE 14B</tspan>
        </text>
        <text y="425" style={{ fontFamily: FONT_HEADING }} fontSize="11" fontWeight="500" letterSpacing="5" fill="#0a0a0a" opacity="0.7">
          SPEC / METADATA · JETBRAINS MONO
        </text>
      </g>
    </Sheet>
  );
}

// ──────────────────────────────────────────────────────────────────────
// OGCard · used inline inside WebHeroSheet (no nested <svg>).
// ──────────────────────────────────────────────────────────────────────
function OGCard({ x, y, scale, tone }: { x: number; y: number; scale: number; tone: Tone }) {
  const w = 1200;
  const h = 630;
  const ink = tone === "dark" ? "#f0ebdd" : "#0a0a0a";
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <rect
        width={w}
        height={h}
        fill={tone === "dark" ? "#0c0c0c" : "#dcd6c8"}
        stroke="#0a0a0a"
        strokeOpacity="0.5"
        strokeWidth={1 / scale}
      />
      <rect x="32" y="32" width={w - 64} height={h - 64} fill="none" stroke={ink} strokeOpacity="0.5" strokeWidth={1 / scale} />
      <g transform="translate(80, 240)">
        <ProductionEngineIcon size={220} ink={ink} />
      </g>
      <g style={{ fontFamily: FONT_HEADING }} fill={ink}>
        <text x="380" y="305" fontSize="92" fontWeight="700" letterSpacing="6">
          PRODUCTION
        </text>
        <text x="380" y="395" fontSize="92" fontWeight="700" letterSpacing="6">
          ENGINE
        </text>
        <text x="380" y="445" fontSize="15" fontWeight="500" letterSpacing="5" opacity="0.75">
          POWERING COMMERCIAL FILM &amp; PHOTO PRODUCTIONS
        </text>
      </g>
      <g style={{ fontFamily: FONT_HEADING }} fill={ink} opacity="0.55">
        <text x="80" y="80" fontSize="14" fontWeight="600" letterSpacing="6">
          DWG. PE-BR-005
        </text>
        <text x={w - 80} y="80" fontSize="14" fontWeight="600" letterSpacing="6" textAnchor="end">
          REV. A · 2026
        </text>
        <text x="80" y={h - 50} fontSize="12" fontWeight="500" letterSpacing="5">
          PRODUCTION ENGINE
        </text>
        <text x={w - 80} y={h - 50} fontSize="12" fontWeight="500" letterSpacing="5" textAnchor="end">
          EST. 2024
        </text>
      </g>
    </g>
  );
}

// ──────────────────────────────────────────────────────────────────────
// SHEET 05 · WEB HERO + OG
// ──────────────────────────────────────────────────────────────────────
export function WebHeroSheet() {
  const w = 1600;
  const h = 1300;
  return (
    <Sheet w={w} h={h} tone="light" id="web-hero" label="SHEET 05 · WEB HERO / OG" sheet="DWG. PE-BR-005">
      <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a">
        <text x="80" y="100" fontSize="40" fontWeight="700" letterSpacing="6">
          WEB HERO &amp; OG COVER
        </text>
        <text x="80" y="130" fontSize="12" fontWeight="500" letterSpacing="6" opacity="0.65">
          1200×630 OPEN-GRAPH · 2560×900 WEB HERO
        </text>
      </g>

      <text
        x="80"
        y="180"
        style={{ fontFamily: FONT_HEADING }}
        fontSize="11"
        fontWeight="600"
        letterSpacing="5"
        opacity="0.6"
        fill="#0a0a0a"
      >
        A · DARK · 1200×630 · 0.58×
      </text>
      <OGCard x={80} y={200} scale={0.58} tone="dark" />

      <text
        x="820"
        y="180"
        style={{ fontFamily: FONT_HEADING }}
        fontSize="11"
        fontWeight="600"
        letterSpacing="5"
        opacity="0.6"
        fill="#0a0a0a"
      >
        B · LIGHT · 1200×630 · 0.58×
      </text>
      <OGCard x={820} y={200} scale={0.58} tone="light" />

      <text
        x="80"
        y="640"
        style={{ fontFamily: FONT_HEADING }}
        fontSize="11"
        fontWeight="600"
        letterSpacing="5"
        opacity="0.6"
        fill="#0a0a0a"
      >
        C · WEB HERO · 2560×900 · 0.59×
      </text>
      <g transform="translate(80, 660) scale(0.59)">
        <rect width={2560} height={900} fill="#dcd6c8" stroke="#0a0a0a" strokeOpacity="0.4" />
        <rect x="60" y="60" width={2440} height={780} fill="none" stroke="#0a0a0a" strokeOpacity="0.5" />
        <g transform="translate(140, 140)">
          <ProductionEngineIcon size={140} ink="#0a0a0a" />
        </g>
        <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a">
          <text x="140" y="490" fontSize="172" fontWeight="700" letterSpacing="8">
            PRODUCTION ENGINE.
          </text>
          <text x="140" y="560" fontSize="28" fontWeight="500" letterSpacing="14" opacity="0.7">
            POWERING COMMERCIAL FILM &amp; PHOTO PRODUCTIONS · EST. 2024
          </text>
        </g>
        <g transform="translate(140, 700)">
          <FilmStripBg x={0} y={0} width={2280} height={42} ink="#0a0a0a" op={0.55} />
        </g>
      </g>
    </Sheet>
  );
}

// ──────────────────────────────────────────────────────────────────────
// SHEET 06 · FAVICON / APP ICON
// ──────────────────────────────────────────────────────────────────────
export function FaviconSheet() {
  const w = 1600;
  const h = 620;
  const sizes = [16, 24, 32, 48, 64, 96, 128, 192];
  return (
    <Sheet w={w} h={h} tone="light" id="favicon" label="SHEET 06 · FAVICON / APP ICON" sheet="DWG. PE-BR-006">
      <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a">
        <text x="80" y="100" fontSize="40" fontWeight="700" letterSpacing="6">
          FAVICON · APP ICON
        </text>
        <text x="80" y="130" fontSize="12" fontWeight="500" letterSpacing="6" opacity="0.65">
          OPAQUE SQUARE · SYSTEM MASKING · 16PX TO 192PX
        </text>
      </g>

      <g transform="translate(80, 200)">
        <rect width="200" height="200" fill="#0c0c0c" stroke="#0a0a0a" strokeOpacity="0.5" />
        <rect x="10" y="10" width="180" height="180" fill="none" stroke="#dcd6c8" strokeOpacity="0.4" strokeDasharray="2 3" />
        <image href="/icon.svg" width="200" height="200" />
        <text style={{ fontFamily: FONT_HEADING }} fontSize="11" fontWeight="600" letterSpacing="5" y="225" fill="#0a0a0a" opacity="0.8">
          A · DARK SQUARE
        </text>
        <text style={{ fontFamily: FONT_HEADING }} fontSize="9" fontWeight="500" letterSpacing="4" y="243" fill="#0a0a0a" opacity="0.55">
          1024 MASTER
        </text>
      </g>

      <g transform="translate(310, 200)">
        <rect width="200" height="200" fill="#dcd6c8" stroke="#0a0a0a" strokeOpacity="0.5" />
        <rect x="10" y="10" width="180" height="180" fill="none" stroke="#0a0a0a" strokeOpacity="0.4" strokeDasharray="2 3" />
        <image href="/icon.svg" width="200" height="200" />
        <text style={{ fontFamily: FONT_HEADING }} fontSize="11" fontWeight="600" letterSpacing="5" y="225" fill="#0a0a0a" opacity="0.8">
          B · WEB ICON
        </text>
        <text style={{ fontFamily: FONT_HEADING }} fontSize="9" fontWeight="500" letterSpacing="4" y="243" fill="#0a0a0a" opacity="0.55">
          OPAQUE SQUARE
        </text>
      </g>

      <g transform="translate(540, 200)">
        <rect width="200" height="200" rx="44" fill="#0c0c0c" />
        <image href="/icon.svg" width="200" height="200" />
        <text style={{ fontFamily: FONT_HEADING }} fontSize="11" fontWeight="600" letterSpacing="5" y="225" fill="#0a0a0a" opacity="0.8">
          C · APPLE TOUCH
        </text>
        <text style={{ fontFamily: FONT_HEADING }} fontSize="9" fontWeight="500" letterSpacing="4" y="243" fill="#0a0a0a" opacity="0.55">
          OS APPLIES MASK
        </text>
      </g>

      <text
        x="820"
        y="190"
        style={{ fontFamily: FONT_HEADING }}
        fontSize="11"
        fontWeight="600"
        letterSpacing="5"
        opacity="0.6"
        fill="#0a0a0a"
      >
        D · SIZE LADDER
      </text>
      <g transform="translate(820, 410)">
        {(() => {
          let xCursor = 0;
          return sizes.map((s) => {
            const nodeX = xCursor;
            const node = (
              <g key={s} transform={`translate(${nodeX}, ${-s})`}>
                <image href="/icon.svg" width={s} height={s} />
                <text
                  x={s / 2}
                  y={s + 18}
                  fontSize="10"
                  style={{ fontFamily: FONT_HEADING }}
                  fontWeight="600"
                  textAnchor="middle"
                  fill="#0a0a0a"
                  opacity="0.7"
                >
                  {s}px
                </text>
              </g>
            );
            xCursor += s + 24;
            return node;
          });
        })()}
      </g>
    </Sheet>
  );
}

// ──────────────────────────────────────────────────────────────────────
// SHEET 07 · DECK TITLE SLIDE
// ──────────────────────────────────────────────────────────────────────
export function DeckSlideSheet() {
  const w = 1600;
  const h = 1020;
  return (
    <Sheet w={w} h={h} tone="light" id="deck" label="SHEET 07 · DECK TITLE SLIDE" sheet="DWG. PE-BR-007">
      <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a">
        <text x="80" y="100" fontSize="40" fontWeight="700" letterSpacing="6">
          PITCH DECK · TITLE
        </text>
        <text x="80" y="130" fontSize="12" fontWeight="500" letterSpacing="6" opacity="0.65">
          1920×1080 · 16:9 · TITLE FRAME · RENDERED AT 0.71×
        </text>
      </g>

      <g transform="translate(120, 180) scale(0.71)">
        <rect width="1920" height="1080" fill="#dcd6c8" stroke="#0a0a0a" strokeOpacity="0.6" strokeWidth={1 / 0.71} />
        <rect x="80" y="80" width="1760" height="920" fill="none" stroke="#0a0a0a" strokeOpacity="0.45" />
        <line x1="80" y1="120" x2="120" y2="80" stroke="#0a0a0a" />
        <line x1="1840" y1="120" x2="1800" y2="80" stroke="#0a0a0a" />
        <line x1="80" y1="960" x2="120" y2="1000" stroke="#0a0a0a" />
        <line x1="1840" y1="960" x2="1800" y2="1000" stroke="#0a0a0a" />

        <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a" opacity="0.7">
          <text x="120" y="150" fontSize="20" fontWeight="600" letterSpacing="10">
            DOC. PE-PITCH-001 · REV A · 2026
          </text>
          <text x="1800" y="150" fontSize="20" fontWeight="600" letterSpacing="10" textAnchor="end">
            CONFIDENTIAL · 01 / 24
          </text>
        </g>

        <g transform="translate(140, 250) scale(0.85)">
          <HeroCameraInline w={900} h={700} showCallouts showDims={false} showFig={false} idPrefix="deck" />
        </g>

        <g transform="translate(1000, 320)">
          <line x1="0" y1="0" x2="820" y2="0" stroke="#0a0a0a" strokeOpacity="0.55" />
          <text style={{ fontFamily: FONT_HEADING }} fontSize="22" fontWeight="600" letterSpacing="8" fill="#0a0a0a" y="50" opacity="0.7">
            A FILM PRODUCTION COMPANY · EST. 2024
          </text>
          <text style={{ fontFamily: FONT_HEADING }} fontSize="120" fontWeight="700" letterSpacing="6" fill="#0a0a0a" y="200">
            PRODUCTION
          </text>
          <text style={{ fontFamily: FONT_HEADING }} fontSize="120" fontWeight="700" letterSpacing="6" fill="#0a0a0a" y="340">
            ENGINE.
          </text>
          <line x1="0" y1="390" x2="820" y2="390" stroke="#0a0a0a" strokeOpacity="0.55" />
          <text style={{ fontFamily: FONT_HEADING }} fontSize="26" fontWeight="500" letterSpacing="12" fill="#0a0a0a" y="450" opacity="0.78">
            POWERING COMMERCIAL FILM &amp;
          </text>
          <text style={{ fontFamily: FONT_HEADING }} fontSize="26" fontWeight="500" letterSpacing="12" fill="#0a0a0a" y="488" opacity="0.78">
            PHOTO PRODUCTIONS.
          </text>
        </g>

        <g style={{ fontFamily: FONT_HEADING }} fill="#0a0a0a" opacity="0.7">
          <text x="120" y="990" fontSize="20" fontWeight="600" letterSpacing="10">
            PRODUCTION ENGINE
          </text>
          <text x="1800" y="990" fontSize="20" fontWeight="600" letterSpacing="10" textAnchor="end">
            EST. 2024
          </text>
        </g>
      </g>
    </Sheet>
  );
}

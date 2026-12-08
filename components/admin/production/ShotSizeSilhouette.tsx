/**
 * Shot size silhouette SVGs for storyboard frames.
 * Visual style matches the blog post figure: geometric human figure,
 * #505050 fill on transparent background, cropped to shot framing.
 */

const FIGURE_COLOR = "#404040";
const FIGURE_LIGHT = "#383838";

interface Props {
  size: string | null;
  className?: string;
}

export default function ShotSizeSilhouette({ size, className = "" }: Props) {
  const Graphic = SIZE_GRAPHICS[size || ""] || DefaultPlaceholder;
  return (
    <div className={`w-full h-full flex items-center justify-center bg-[#0D0D0D] ${className}`}>
      <Graphic />
    </div>
  );
}

function DefaultPlaceholder() {
  return (
    <div className="text-center text-muted">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="w-10 h-10 mx-auto mb-1">
        <path d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0022.5 18.75V5.25A2.25 2.25 0 0020.25 3H3.75A2.25 2.25 0 001.5 5.25v13.5A2.25 2.25 0 003.75 21z" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
        Storyboard
      </span>
    </div>
  );
}

/** Full human figure used by all shot sizes. viewBox is adjusted per size to "crop" the frame. */
function Figure({ fill = FIGURE_COLOR, light = FIGURE_LIGHT }: { fill?: string; light?: string }) {
  return (
    <g>
      {/* Head */}
      <circle cx="100" cy="22" r="14" fill={fill} />
      {/* Neck */}
      <rect x="96" cy="36" width="8" height="10" fill={light} />
      {/* Torso */}
      <path d="M80 46 L120 46 L117 92 L83 92 Z" fill={fill} />
      {/* Shoulders */}
      <circle cx="80" cy="50" r="6" fill={fill} />
      <circle cx="120" cy="50" r="6" fill={fill} />
      {/* Left arm */}
      <path d="M76 50 L72 90 L80 90 L82 52 Z" fill={light} />
      {/* Right arm */}
      <path d="M124 50 L128 90 L120 90 L118 52 Z" fill={light} />
      {/* Hips */}
      <path d="M83 92 L117 92 L115 108 L85 108 Z" fill={fill} />
      {/* Left leg */}
      <path d="M86 108 L98 108 L96 178 L88 178 Z" fill={light} />
      {/* Right leg */}
      <path d="M102 108 L114 108 L112 178 L104 178 Z" fill={light} />
      {/* Feet */}
      <rect x="86" y="176" width="12" height="5" fill={fill} />
      <rect x="102" y="176" width="12" height="5" fill={fill} />
    </g>
  );
}

// ── Extreme Wide Shot: full figure, lots of environment ──
function ExtremeWideShot() {
  return (
    <svg viewBox="20 -40 160 260" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
      <Figure />
      {/* Ground line */}
      <line x1="0" y1="185" x2="200" y2="185" stroke="#252525" strokeWidth="1" />
    </svg>
  );
}

// ── Wide Shot: full figure with some headroom/footroom ──
function WideShot() {
  return (
    <svg viewBox="40 -10 120 210" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
      <Figure />
      <line x1="30" y1="185" x2="170" y2="185" stroke="#252525" strokeWidth="1" />
    </svg>
  );
}

// ── Full Shot: figure fills frame, head to feet ──
function FullShot() {
  return (
    <svg viewBox="55 2 90 186" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
      <Figure />
    </svg>
  );
}

// ── Medium Full Shot: head to knees ──
function MediumFullShot() {
  return (
    <svg viewBox="55 0 90 155" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
      <Figure />
    </svg>
  );
}

// ── Medium Shot: head to waist ──
function MediumShot() {
  return (
    <svg viewBox="60 0 80 110" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
      <Figure />
    </svg>
  );
}

// ── Medium Close-Up: head to mid-chest ──
function MediumCloseUp() {
  return (
    <svg viewBox="65 0 70 80" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
      <Figure />
    </svg>
  );
}

// ── Close-Up: head and shoulders ──
function CloseUp() {
  return (
    <svg viewBox="70 0 60 60" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
      <Figure />
    </svg>
  );
}

// ── Extreme Close-Up: face only ──
function ExtremeCloseUp() {
  return (
    <svg viewBox="78 4 44 32" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
      <Figure />
    </svg>
  );
}

const SIZE_GRAPHICS: Record<string, React.ComponentType> = {
  ES: ExtremeWideShot,
  WS: WideShot,
  FS: FullShot,
  MFS: MediumFullShot,
  MS: MediumShot,
  MCU: MediumCloseUp,
  CU: CloseUp,
  ECU: ExtremeCloseUp,
};

import type { SVGProps } from "react";

/** PE outlined from Rajdhani Bold, the brand heading family, at one uniform scale. */
export function ProductionEngineMark({ ink = "#0a0a0a" }: { ink?: string }) {
  return (
    <path
      fill={ink}
      fillRule="evenodd"
      d="M0 0h86l14 14v86H14L0 86ZM23.328 75L16.719 75Q15.086 75 15.086 73.367L15.086 26.633Q15.086 25 16.719 25L35.692 25Q41.757 25 45.101 28.305Q48.445 31.61 48.445 37.675L48.445 45.14Q48.445 51.205 45.101 54.51Q41.757 57.815 35.692 57.815L25.894 57.815Q24.961 57.815 24.961 58.67L24.961 73.367Q24.961 75 23.328 75ZM25.816 49.184L34.059 49.184Q36.547 49.184 37.558 48.134Q38.569 47.084 38.569 44.673L38.569 38.142Q38.569 35.653 37.558 34.603Q36.547 33.554 34.059 33.554L25.816 33.554Q24.961 33.554 24.961 34.409L24.961 48.328Q24.961 49.184 25.816 49.184ZM83.359 75L57.932 75Q56.299 75 56.299 73.367L56.299 26.633Q56.299 25 57.932 25L83.359 25Q84.914 25 84.914 26.633L84.914 31.921Q84.914 33.554 83.359 33.554L67.107 33.554Q66.174 33.554 66.174 34.409L66.174 44.518Q66.174 45.373 67.107 45.373L80.404 45.373Q82.037 45.373 82.037 47.006L82.037 52.294Q82.037 53.927 80.404 53.927L67.107 53.927Q66.174 53.927 66.174 54.782L66.174 65.591Q66.174 66.446 67.107 66.446L83.359 66.446Q84.914 66.446 84.914 68.079L84.914 73.367Q84.914 75 83.359 75Z"
    />
  );
}

/** Standalone brand mark for footers, CTAs, navigation, and app chrome. */
export function ProductionEngineIcon({
  size = 24,
  ink = "currentColor",
  ...props
}: SVGProps<SVGSVGElement> & { size?: number; ink?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" xmlns="http://www.w3.org/2000/svg" {...props}>
      <ProductionEngineMark ink={ink} />
    </svg>
  );
}

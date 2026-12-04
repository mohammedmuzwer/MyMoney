/**
 * The My Money logo: two nested M's, green on a navy tile. The same shapes
 * are drawn in index.html (the opening animation) and public/favicon.svg, so
 * keep all three in step if the logo changes.
 *
 * Coordinates are centred on the mark; the tile is 229 units square.
 */
export const MM_OUTER =
  "M-60.05 -64.47A3 3 0 0 1 -57.05 -64.29L0 -26.5L57.05 -64.29A3 3 0 0 1 60.05 -64.47L71.47 -58.76A10 10 0 0 1 77 -49.82L77 24.62A10 10 0 0 1 72.5 32.96L54.25 45L54.25 -34L1.11 1.27A2 2 0 0 1 -1.11 1.27L-54.25 -34L-54.25 45L-72.5 32.96A10 10 0 0 1 -77 24.62L-77 -49.82A10 10 0 0 1 -71.47 -58.76Z";
export const MM_INNER =
  "M-44.5 -4.53A4 4 0 0 1 -38.17 -7.78L0 19.5L38.17 -7.78A4 4 0 0 1 44.5 -4.53L44.5 51.48A1 1 0 0 1 44.07 52.3L25.5 65.25L25.5 26.25L0.29 44.05A0.5 0.5 0 0 1 -0.29 44.05L-25.5 26.25L-25.5 65.25L-44.07 52.3A1 1 0 0 1 -44.5 51.48Z";

/** The logo tile. Size it with className (it's square). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="-114.5 -114.5 229 229" className={className} aria-hidden="true">
      <rect x="-114.5" y="-114.5" width="229" height="229" rx="65" fill="#010228" />
      <g fill="#1cfb53">
        <path d={MM_OUTER} />
        <path d={MM_INNER} />
      </g>
    </svg>
  );
}

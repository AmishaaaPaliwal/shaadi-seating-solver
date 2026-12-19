/** The bride and groom seen from above, for the stage on the 2D plan and the guest map. */
export function Couple({ cx, cy, s = 1, labels = true }: { cx: number; cy: number; s?: number; labels?: boolean }) {
  return (
    <g transform={`translate(${cx} ${cy}) scale(${s})`} className="couple" pointerEvents="none">
      {/* thrones */}
      <rect x="-40" y="-20" width="34" height="34" rx="9" fill="#d9a441" />
      <rect x="6" y="-20" width="34" height="34" rx="9" fill="#d9a441" />
      {/* groom: ivory sherwani, orange safa with a plume */}
      <g transform="translate(-23 0)">
        <ellipse cx="0" cy="4" rx="14" ry="10" fill="#f3e2bd" stroke="#c9a96a" strokeWidth="1.2" />
        <circle cx="0" cy="-2" r="8.5" fill="#e8731a" />
        <path d="M-6 -6 Q0 -10 6 -6" stroke="#f6c35b" strokeWidth="1.6" fill="none" />
        <circle cx="0" cy="-9" r="2.2" fill="#f6e7b0" />
      </g>
      {/* bride: red lehenga and dupatta with a gold border */}
      <g transform="translate(23 0)">
        <ellipse cx="0" cy="5" rx="16" ry="11" fill="#c8102e" />
        <circle cx="0" cy="-2" r="9" fill="#d4183a" stroke="#f2c14e" strokeWidth="1.8" />
        <circle cx="0" cy="0.5" r="4.6" fill="#e6bf9c" />
      </g>
      {labels && (
        <>
          <text x="-23" y="30" className="couple-t">Groom</text>
          <text x="23" y="30" className="couple-t">Bride</text>
        </>
      )}
    </g>
  );
}

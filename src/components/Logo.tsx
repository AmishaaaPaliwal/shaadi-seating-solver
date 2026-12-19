/** Marigold (genda phool) mark: two rings of petals around a burgundy centre. */
export function Logo({ className, size }: { className?: string; size?: number }) {
  const ring = (n: number, rx: number, ry: number, d: number, off: number, fill: string) => (
    <g fill={fill}>
      {Array.from({ length: n }, (_, i) => (
        <ellipse key={i} rx={rx} ry={ry} transform={`rotate(${(360 / n) * i + off}) translate(0 -${d})`} />
      ))}
    </g>
  );
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <g transform="translate(32 32)">
        {ring(8, 8, 16, 13, 0, '#e8731a')}
        {ring(8, 6, 11, 9, 22.5, '#f2b33d')}
        <circle r="7" fill="#800020" />
        <circle r="3" fill="#fbe9c6" />
      </g>
    </svg>
  );
}

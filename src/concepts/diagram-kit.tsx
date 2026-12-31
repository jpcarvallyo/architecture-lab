import type { ReactNode } from "react";

export function DiagramFrame({
  label,
  children,
  controls,
}: {
  label: string;
  children: ReactNode;
  controls?: ReactNode;
}) {
  return (
    <figure className="overflow-hidden rounded-lg border border-border bg-card">
      {controls ? <div className="flex flex-wrap gap-2 border-b border-border px-3 py-2">{controls}</div> : null}
      <svg viewBox="0 0 720 280" role="img" aria-label={label} className="h-auto w-full text-foreground">
        <rect width="720" height="280" fill="var(--card)" />
        {children}
      </svg>
    </figure>
  );
}

export function NodeBox({
  x,
  y,
  w = 120,
  h = 52,
  title,
  detail,
  tone = "default",
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
  title: string;
  detail?: string;
  tone?: "default" | "load" | "fail" | "ok" | "muted";
}) {
  const stroke =
    tone === "load" ? "var(--load)" : tone === "fail" ? "var(--fail)" : tone === "ok" ? "var(--proposal)" : "var(--line-strong)";
  const fill = tone === "muted" ? "var(--muted)" : "var(--panel)";
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="6" fill={fill} stroke={stroke} strokeWidth="1.5" />
      <text x={x + w / 2} y={y + (detail ? 22 : h / 2 + 4)} textAnchor="middle" fill="var(--foreground)" fontSize="12" fontFamily="Geist Variable, sans-serif">
        {title}
      </text>
      {detail ? (
        <text x={x + w / 2} y={y + 38} textAnchor="middle" fill="var(--muted-foreground)" fontSize="10" fontFamily="Geist Mono Variable, ui-monospace, monospace">
          {detail}
        </text>
      ) : null}
    </g>
  );
}

export function Arrow({
  x1,
  y1,
  x2,
  y2,
  label,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string;
}) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const hx = x2 - ux * 8;
  const hy = y2 - uy * 8;
  return (
    <g>
      <line x1={x1} y1={y1} x2={hx} y2={hy} stroke="var(--foreground)" strokeWidth="1.5" />
      <polygon
        points={`${x2},${y2} ${hx - uy * 4},${hy + ux * 4} ${hx + uy * 4},${hy - ux * 4}`}
        fill="var(--foreground)"
      />
      {label ? (
        <text
          x={(x1 + x2) / 2}
          y={(y1 + y2) / 2 - 6}
          textAnchor="middle"
          fill="var(--muted-foreground)"
          fontSize="10"
          fontFamily="Geist Mono Variable, ui-monospace, monospace"
        >
          {label}
        </text>
      ) : null}
    </g>
  );
}

export function Caption({ x, y, children }: { x: number; y: number; children: string }) {
  return (
    <text x={x} y={y} fill="var(--muted-foreground)" fontSize="11" fontFamily="Geist Variable, sans-serif">
      {children}
    </text>
  );
}

export function Toggle({
  pressed,
  onPressedChange,
  children,
}: {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={`rounded-md border px-2 py-1 text-xs ${pressed ? "border-foreground bg-muted" : "border-border"}`}
      onClick={() => onPressedChange(!pressed)}
    >
      {children}
    </button>
  );
}

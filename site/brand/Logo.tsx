import { SITE } from "../site.ts";
import { FRAMES, PUPIL } from "./mark.ts";

export function Wordmark({ size = 24, className = "", title = SITE.name }: { size?: number; className?: string; title?: string }) {
  return (
    <span className={`inline-flex items-center gap-[0.24em] whitespace-nowrap font-black leading-none tracking-[-0.03em] ${className}`} style={{ fontSize: Math.round(size * 0.92) }} aria-label={title} role="img">
      <RingMark className="size-[1.1em] shrink-0 text-accent max-[340px]:hidden" />
      <span aria-hidden="true">{SITE.name}</span>
    </span>
  );
}

// 旋转时给四角留出空间；瞳孔固定，视线不跟着转。
export function RingMark({ className = "", spinning = false }: { className?: string; spinning?: boolean }) {
  return (
    <svg viewBox={spinning ? "-2 -2 28 28" : "0 0 24 24"} className={className} fill="currentColor" aria-hidden="true" focusable="false">
      <path d={FRAMES} style={spinning ? { transformOrigin: "12px 12px", animation: "spin-slow 1.5s linear infinite" } : undefined} />
      <circle cx="12" cy="12" r={PUPIL} />
    </svg>
  );
}

const MARK =
  "M20 4H28V26L12 60H3.5L20 24ZM44 4H36V26L52 60H60.5L44 24ZM27.8 36H36.2L40 44H24ZM22.2 48H41.8L47.5 60H16.5Z";

/** The mark alone. Decorative by default: pair it with visible text or give the parent a label. */
export function LogoMark({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <path d={MARK} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

/** Mark and name for the top left of the app. Takes the color of the text around it. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-center gap-2 whitespace-nowrap text-sm font-semibold tracking-tight ${className}`}>
      <LogoMark className="size-5 -translate-y-px" />
      Architecture Lab
    </span>
  );
}

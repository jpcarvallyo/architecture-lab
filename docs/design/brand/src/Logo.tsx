const MARK =
  "M4 56 22 8H34L44.5 36H60V44H47.5L52 56H42.4L37.9 44H18.1L13.6 56ZM28 17.6 21.1 36H34.9Z";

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

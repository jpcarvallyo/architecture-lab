import type { CSSProperties, ReactNode } from "react";
import { PanelLeftClose } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

interface SectionFrameProps {
  title: string;
  testId?: string;
  collapsed: boolean;
  mobileVisible: boolean;
  onToggle: () => void;
  className?: string;
  flush?: boolean;
  inset?: "default" | "comfortable";
  style?: CSSProperties;
  children: ReactNode;
}

export function SectionFrame({
  title,
  testId,
  collapsed,
  mobileVisible,
  onToggle,
  className = "",
  flush = false,
  inset = "default",
  style,
  children,
}: SectionFrameProps) {
  if (collapsed) {
    return (
      <button
        type="button"
        aria-label={title}
        className="hidden w-9 shrink-0 items-center justify-center border-border/70 bg-card/40 px-1 text-[10px] tracking-wide text-muted-foreground hover:bg-muted hover:text-foreground lg:flex"
        style={{ writingMode: "vertical-rl" }}
        aria-expanded={false}
        onClick={onToggle}
      >
        {title}
      </button>
    );
  }

  return (
    <section
      data-testid={testId}
      className={`min-h-0 min-w-0 flex-col bg-card/30 ${mobileVisible ? "flex" : "hidden lg:flex"} ${className}`}
      style={style}
    >
      <header className={`flex h-9 items-center justify-between gap-2 ${inset === "comfortable" ? "px-4" : "px-3"}`}>
        <h2 className="text-xs font-medium tracking-wide text-muted-foreground">{title}</h2>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger
              type="button"
              aria-label="Collapse"
              aria-expanded={true}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={onToggle}
            >
              <PanelLeftClose className="size-3.5" aria-hidden />
            </TooltipTrigger>
            <TooltipContent>Collapse</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </header>
      <div className={`min-h-0 flex-1 ${flush ? "overflow-hidden" : inset === "comfortable" ? "overflow-auto px-4 pt-1 pb-4" : "overflow-auto px-3 pb-3"}`}>{children}</div>
    </section>
  );
}

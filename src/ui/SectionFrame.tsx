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
  style,
  children,
}: SectionFrameProps) {
  if (collapsed) {
    return (
      <button
        type="button"
        className="hidden w-8 shrink-0 items-center justify-center border-border bg-background px-1 text-[11px] text-muted-foreground hover:bg-muted lg:flex"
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
      className={`min-h-0 min-w-0 flex-col bg-background ${mobileVisible ? "flex" : "hidden lg:flex"} ${className}`}
      style={style}
    >
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger
              type="button"
              aria-label="Collapse"
              aria-expanded={true}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={onToggle}
            >
              <PanelLeftClose className="size-4" aria-hidden />
            </TooltipTrigger>
            <TooltipContent>Collapse</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </header>
      <div className={`min-h-0 flex-1 ${flush ? "overflow-hidden" : "overflow-auto p-3"}`}>{children}</div>
    </section>
  );
}

import type { ReactNode } from "react";
import { useMinWidth } from "./useMinWidth";

export function TutorDock({ children }: { children: ReactNode }) {
  const desktop = useMinWidth(1280);
  return (
    <div
      data-testid="lesson-tutor-dock"
      className={desktop ? "min-[1280px]:w-[320px] min-[1280px]:shrink-0 min-[1280px]:self-stretch" : "w-full"}
    >
      {children}
    </div>
  );
}

interface ResizeHandleProps {
  orientation: "vertical" | "horizontal";
  label: string;
  testId: string;
  valueNow: number;
  valueMin: number;
  valueMax: number;
  onDrag: (delta: number) => void;
  onNudge: (delta: number) => void;
  onReset: () => void;
}

const KEY_STEP = 16;

function keyDelta(key: string, vertical: boolean): number {
  if (vertical && key === "ArrowRight") return KEY_STEP;
  if (vertical && key === "ArrowLeft") return -KEY_STEP;
  if (!vertical && key === "ArrowDown") return KEY_STEP;
  if (!vertical && key === "ArrowUp") return -KEY_STEP;
  return 0;
}

export function ResizeHandle({
  orientation,
  label,
  testId,
  valueNow,
  valueMin,
  valueMax,
  onDrag,
  onNudge,
  onReset,
}: ResizeHandleProps) {
  const vertical = orientation === "vertical";
  return (
    <button
      type="button"
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuenow={Math.round(valueNow)}
      aria-valuemin={Math.round(valueMin)}
      aria-valuemax={Math.round(valueMax)}
      title="Drag to resize. Double click to reset."
      data-testid={testId}
      className={`hidden shrink-0 bg-border hover:bg-primary lg:block ${vertical ? "h-full w-1.5 cursor-col-resize" : "h-1.5 w-full cursor-row-resize"}`}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const delta = keyDelta(event.key, vertical);
        if (delta === 0) return;
        event.preventDefault();
        onNudge(delta);
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        const start = vertical ? event.clientX : event.clientY;
        const move = (next: PointerEvent) => onDrag((vertical ? next.clientX : next.clientY) - start);
        const stop = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", stop);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop);
      }}
    />
  );
}

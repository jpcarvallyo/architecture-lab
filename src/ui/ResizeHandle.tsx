interface ResizeHandleProps {
  orientation: "vertical" | "horizontal";
  label: string;
  testId: string;
  onDrag: (delta: number) => void;
  onReset: () => void;
}

export function ResizeHandle({ orientation, label, testId, onDrag, onReset }: ResizeHandleProps) {
  const vertical = orientation === "vertical";
  return (
    <button
      type="button"
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      title="Drag to resize. Double click to reset."
      data-testid={testId}
      className={`hidden shrink-0 bg-border hover:bg-primary lg:block ${vertical ? "h-full w-1.5 cursor-col-resize" : "h-1.5 w-full cursor-row-resize"}`}
      onDoubleClick={onReset}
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

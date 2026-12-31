import { useEffect, useRef, type PointerEvent } from "react";
import { GUESS_MAX_SECONDS, paintGuess, type GuessSample } from "../../learning/guess";

const WIDTH = 600;
const HEIGHT = 300;

export function WaitChart({
  guess,
  actual,
  playhead,
  maxWait,
  drawable,
  showGoal,
  overGoal,
  description,
  onGuess,
}: {
  guess: number[] | null;
  actual?: number[] | null;
  playhead?: number;
  maxWait: number;
  drawable: boolean;
  showGoal: boolean;
  overGoal: boolean;
  description: string;
  onGuess?: (guess: number[]) => void;
}) {
  const drawing = useRef(false);
  const firstStroke = useRef(guess === null);
  const samples = useRef<GuessSample[]>([]);
  const draft = useRef<number[] | null>(guess);

  useEffect(() => {
    if (!drawing.current) draft.current = guess;
  }, [guess]);

  const toPoint = (event: PointerEvent<HTMLDivElement>): GuessSample => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    return { second: x * 60, wait: (1 - y) * maxWait };
  };

  const commit = (next: number[]) => {
    draft.current = next;
    onGuess?.(next);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="relative ml-[52px] h-[300px] border-b border-l border-line-strong">
        <div
          role="img"
          aria-label={description}
          tabIndex={drawable ? 0 : undefined}
          data-testid="lesson-chart"
          className={`absolute inset-0 ${drawable ? "cursor-crosshair touch-none" : "touch-pan-y"}`}
          style={{ touchAction: drawable ? "none" : "pan-y" }}
          onPointerDown={drawable ? (event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drawing.current = true;
            samples.current = [toPoint(event)];
            firstStroke.current = draft.current === null;
            commit(paintGuess(draft.current, samples.current, firstStroke.current));
          } : undefined}
          onPointerMove={drawable ? (event) => {
            if (!drawing.current) return;
            samples.current.push(toPoint(event));
            commit(paintGuess(draft.current, samples.current, firstStroke.current));
          } : undefined}
          onPointerUp={drawable ? () => {
            drawing.current = false;
          } : undefined}
        >
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full fill-none">
            <path d={`M0 ${HEIGHT * 0.6}H${WIDTH}M0 ${HEIGHT * 0.2}H${WIDTH}`} className="stroke-border" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            {showGoal && (
              <path
                d={`M0 ${yFor(2, maxWait)}H${WIDTH}`}
                className="stroke-muted-foreground"
                strokeDasharray="5 4"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {guess && <path d={linePath(guess, maxWait, 60)} className="stroke-proposal" strokeWidth="3" strokeDasharray={actual ? "6 5" : undefined} vectorEffect="non-scaling-stroke" />}
            {actual && <path d={linePath(actual, maxWait, playhead ?? 60)} className={overGoal ? "stroke-load" : "stroke-foreground"} strokeWidth="3" vectorEffect="non-scaling-stroke" />}
          </svg>
          {drawable && !guess && (
            <span className="pointer-events-none absolute left-1/2 top-[46%] -translate-x-1/2 -translate-y-1/2 text-[15px] text-muted-foreground">
              Press and drag from left to right
            </span>
          )}
        </div>
        <span className="absolute top-[60%] right-[calc(100%+8px)] -translate-y-1/2 font-mono text-xs whitespace-nowrap text-muted-foreground">
          {axisLabel(maxWait * 0.4)}
        </span>
        <span className="absolute top-[20%] right-[calc(100%+8px)] -translate-y-1/2 font-mono text-xs whitespace-nowrap text-muted-foreground">
          {axisLabel(maxWait * 0.8)}
        </span>
      </div>
      <div className="ml-[52px] flex justify-between font-mono text-xs text-muted-foreground">
        <span>now</span>
        <span>30 s</span>
        <span>1 min</span>
      </div>
    </div>
  );
}

function yFor(wait: number, maxWait: number): number {
  return HEIGHT - (Math.min(wait, maxWait) / maxWait) * HEIGHT;
}

function linePath(values: number[], maxWait: number, until: number): string {
  const last = Math.min(60, Math.max(0, Math.floor(until)));
  return values.slice(0, last + 1).map((wait, index) => {
    const x = (index / 60) * WIDTH;
    const y = yFor(wait, maxWait);
    return `${index === 0 ? "M" : "L"}${x} ${y}`;
  }).join(" ");
}

function axisLabel(seconds: number): string {
  if (seconds >= 60) return `${Math.round((seconds / 60) * 10) / 10} min`.replace(".0 min", " min");
  return `${Math.round(seconds)} s`;
}

export const PREDICT_MAX_WAIT = GUESS_MAX_SECONDS;

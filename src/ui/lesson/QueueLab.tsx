import { arrivingNote, filledSlots, finishedPerSecond, queueTone, slotLabel } from "../../learning/lab-display";
import { formatWait, GOAL_SECONDS, type QueueRun, type QueueSettings } from "../../learning/queue-model";
import { CHART_LEFT_CLASS } from "./chart-axis";
import { WaitChart } from "./WaitChart";

export function QueueLab({
  settings,
  run,
  second,
  guess,
  actual,
  playhead,
  maxWait,
  drawable,
  showGoal,
  chartCaption,
  onGuess,
}: {
  settings: QueueSettings;
  run: QueueRun;
  second: number;
  guess: number[] | null;
  actual?: number[] | null;
  playhead?: number;
  maxWait: number;
  drawable: boolean;
  showGoal: boolean;
  chartCaption: string;
  onGuess?: (guess: number[]) => void;
}) {
  const waiting = run.waiting[Math.min(second, run.waiting.length - 1)] ?? 0;
  const refused = run.refused[Math.min(second, run.refused.length - 1)] ?? 0;
  const filled = filledSlots(waiting, settings.limit);
  const longestSoFar = Math.max(0, ...run.waits.slice(0, Math.min(second, 60) + 1));
  const tone = queueTone({ ...run, longestWait: longestSoFar });
  const slotClass = tone === "load" ? "bg-load" : "bg-muted-foreground";

  return (
    <section className="flex min-w-0 flex-1 flex-col gap-4">
      <div className="flex flex-col gap-5 rounded-lg border border-border bg-panel px-5 py-[22px] sm:px-6">
        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:gap-2.5">
          <div className="flex w-full flex-col gap-1 rounded-[5px] border border-line-strong bg-card p-3 sm:w-32">
            <span className="font-semibold">Arriving</span>
            <span className="font-mono text-[17px]">{Math.round(run.attempts[Math.min(second, 60)] ?? 0)}/s</span>
            <span className="text-xs text-muted-foreground">{arrivingNote(settings, run, second)}</span>
          </div>
          <Arrow label="Jobs enter the queue" />
          <div className={`flex min-w-0 flex-1 flex-col gap-2 rounded-[5px] border bg-card px-3.5 py-3 ${tone === "load" ? "border-load" : "border-line-strong"}`}>
            <span className="flex justify-between gap-2">
              <span className="font-semibold">Queue</span>
              <span className="text-xs text-muted-foreground">{slotLabel(settings)}</span>
            </span>
            <span aria-hidden="true" className="flex gap-[3px]">
              {Array.from({ length: 10 }, (_, slot) => (
                <span key={slot} className={`h-[30px] flex-1 ${slot < filled ? slotClass : "bg-border"}`} />
              ))}
            </span>
            <span className="flex justify-between gap-2 font-mono text-sm">
              <span className="text-muted-foreground">{Math.round(waiting).toLocaleString("en-US")} waiting</span>
              {settings.limit !== null && refused > 0 && <span>{Math.round(refused).toLocaleString("en-US")}/s refused</span>}
            </span>
          </div>
          <Arrow label="Workers take jobs from the queue" />
          <div className="flex w-full flex-col gap-1.5 rounded-[5px] border border-line-strong bg-card p-3 sm:w-[140px]">
            <span className="font-semibold">Workers</span>
            <span aria-hidden="true" className="flex min-h-3 flex-wrap gap-1">
              {Array.from({ length: settings.workers }, (_, index) => (
                <span key={index} className="size-3 bg-foreground" />
              ))}
            </span>
            <span className="font-mono text-[17px]">{run.capacity}/s</span>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex justify-between gap-3">
            <span className="font-semibold">How long a new job waits</span>
            <span className="font-mono text-muted-foreground">{chartCaption}</span>
          </div>
          <WaitChart
            guess={guess}
            actual={actual}
            playhead={playhead}
            maxWait={maxWait}
            longestWait={longestSoFar}
            drawable={drawable}
            showGoal={showGoal}
            overGoal={longestSoFar > GOAL_SECONDS}
            description={drawable ? (guess ? "Your guess on the wait chart" : "Empty chart for your guess, 0 to 2.5 minutes over one minute") : `Wait chart. Longest wait ${formatWait(longestSoFar)}.`}
            onGuess={onGuess}
          />
          <ChartLegend guess={Boolean(guess)} actual={Boolean(actual)} showGoal={showGoal} overGoal={longestSoFar > GOAL_SECONDS} />
        </div>
        {showGoal && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Longest wait" value={formatWait(run.longestWait)} alert={run.longestWait > GOAL_SECONDS} />
            <Stat label="Finished" value={`${Math.round(finishedPerSecond(run, 60))}/s`} />
            <Stat label="Refused" value={`${Math.round(run.refused[60]).toLocaleString("en-US")}/s`} />
            <Stat label="Attempts arriving" value={`${Math.round(run.attempts[60]).toLocaleString("en-US")}/s`} />
          </dl>
        )}
      </div>
      <p className="text-xs text-muted-foreground">A simplified teaching model, not a simulation-engine result.</p>
    </section>
  );
}

function ChartLegend({ guess, actual, showGoal, overGoal }: { guess: boolean; actual: boolean; showGoal: boolean; overGoal: boolean }) {
  if (!guess && !actual && !showGoal) return null;
  return (
    <div className={`${CHART_LEFT_CLASS} flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground`}>
      {guess && (
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="w-[18px] border-t-[3px] border-dashed border-proposal" />
          Your guess
        </span>
      )}
      {actual && (
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className={`w-[18px] border-t-[3px] ${overGoal ? "border-load" : "border-foreground"}`} />
          What happens
        </span>
      )}
      {showGoal && (
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="w-[18px] border-t border-dashed border-muted-foreground" />
          2 second goal
        </span>
      )}
    </div>
  );
}

function Arrow({ label }: { label: string }) {
  return (
    <svg role="img" aria-label={label} width="44" height="12" viewBox="0 0 44 12" className="mx-auto shrink-0 rotate-90 sm:mx-0 sm:rotate-0">
      <path d="M0 6H36" className="stroke-muted-foreground" strokeWidth="2" fill="none" />
      <path d="M35 1l9 5-9 5z" className="fill-muted-foreground" />
    </svg>
  );
}

function Stat({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`font-mono text-lg ${alert ? "text-load" : ""}`}>{value}</dd>
    </div>
  );
}

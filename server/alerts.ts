import type { ColabUsage } from "./colab";

const MINUTE = 60_000;
const CHECK_MINUTES = 10;

export interface AlertConfig {
  enabled: boolean;
  afterMinutes: number;
  repeatMinutes: number;
}

export interface AlertState {
  /** First check that saw an active machine. */
  activeSince: number | null;
  lastAlertAt: number | null;
}

export interface Alert {
  title: string;
  body: string;
}

export const idle: AlertState = { activeSince: null, lastAlertAt: null };

function nextAlertAt({ activeSince, lastAlertAt }: AlertState, config: AlertConfig) {
  if (activeSince === null) return null;
  return lastAlertAt === null
    ? activeSince + config.afterMinutes * MINUTE
    : lastAlertAt + config.repeatMinutes * MINUTE;
}

/** The caller records `lastAlertAt` only once the alert was actually sent. */
export function evaluate(
  previous: AlertState,
  usage: ColabUsage,
  now: number,
  config: AlertConfig,
): { state: AlertState; alert: Alert | null } {
  if (usage.assignments <= 0) return { state: idle, alert: null };
  const activeSince = previous.activeSince ?? now;
  const state = { ...previous, activeSince };
  if (now < nextAlertAt(state, config)!) return { state, alert: null };
  const minutes = Math.floor((now - activeSince) / MINUTE);
  return {
    state,
    alert: {
      title: "Colab machine still running",
      body:
        `Running for at least ${minutes} min. Active machines: ${usage.assignments}. ` +
        `${usage.ratePerHour.toFixed(2)} units/h, ${usage.balance.toFixed(2)} units left.`,
    },
  };
}

export interface WatcherDeps {
  readSettings(): Promise<AlertConfig | null>;
  onSettingsChange(listener: () => void): () => void;
  /** Null when the balance could not be read. */
  readUsage(): Promise<ColabUsage | null>;
  send(alert: Alert & { key: string }): Promise<{ status: string }>;
  now(): number;
  /** Returns a function that cancels the timer. */
  setTimer(run: () => void, delayMs: number): () => void;
  log(message: string): void;
}

/** Checks Colab while the alert is switched on. Returns the function that stops it. */
export function startWatcher(deps: WatcherDeps): () => void {
  let state = idle;
  let cancelTimer = () => {};
  // A run belongs to one generation; settings changes and stop() make older runs stale.
  let generation = 0;

  async function check(mine: number) {
    const config = await deps.readSettings();
    if (mine !== generation) return;
    if (!config?.enabled) {
      state = idle;
      return;
    }
    let delay = Math.min(CHECK_MINUTES, config.afterMinutes) * MINUTE;
    try {
      const usage = await deps.readUsage();
      if (mine !== generation) return;
      if (usage) {
        const result = evaluate(state, usage, deps.now(), config);
        state = result.state;
        if (result.alert) {
          const { status } = await deps.send({ ...result.alert, key: "colab-active" });
          if (mine !== generation) return;
          if (status !== "rate_limited") state = { ...state, lastAlertAt: deps.now() };
        }
        const due = nextAlertAt(state, config);
        const wait = due === null ? 0 : due - deps.now();
        if (wait > 0) delay = Math.min(delay, Math.max(wait, MINUTE));
      }
    } catch {
      deps.log("Colab alert check failed; it will be retried.");
    }
    if (mine === generation) schedule(delay);
  }

  function run() {
    cancelTimer();
    const mine = ++generation;
    check(mine).catch(() => {
      deps.log("Colab alert settings could not be read; it will be retried.");
      if (mine === generation) schedule(MINUTE);
    });
  }

  function schedule(delay: number) {
    cancelTimer = deps.setTimer(run, delay);
  }

  const unsubscribe = deps.onSettingsChange(run);
  run();

  return () => {
    generation++;
    cancelTimer();
    unsubscribe();
  };
}

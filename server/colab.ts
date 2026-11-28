import { spawn } from "node:child_process";
import type {
  UsageAccount,
  UsageDetail,
  UsageReport,
  UsageScope,
} from "@getpaseo/plugin/server/usage";

const TIMEOUT_MS = 15_000;
const IDLE_RECHECK_MS = 30 * 60_000;
const ERRORS_BEFORE_WAIT = 3;
const SIGN_IN_NEEDED = "Sign in needed: run `colab usage` in a terminal (inside WSL on Windows).";

// $1 is the action, $2 the optional CLI path. Values stay positional, never inside the script.
const SCRIPT = [
  'c="$2"',
  '[ -n "$c" ] || c=$(command -v colab) || c="$HOME/.local/bin/colab"',
  'if [ "$1" = check ]; then command -v "$c" >/dev/null; else exec "$c" usage; fi',
].join("; ");

export type Action = "check" | "usage";

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export type Run = (file: string, args: string[]) => Promise<RunResult>;

export function buildCommand(action: Action, platform: NodeJS.Platform, env: NodeJS.ProcessEnv) {
  const shell = ["sh", "-c", SCRIPT, "sh", action, env.COLAB_USAGE_CLI?.trim() ?? ""];
  if (platform !== "win32") return { file: shell[0]!, args: shell.slice(1) };
  const distro = env.COLAB_USAGE_WSL_DISTRO?.trim();
  return { file: "wsl.exe", args: [...(distro ? ["-d", distro] : []), "-e", ...shell] };
}

/** Runs a program with stdin closed, so a sign-in prompt ends instead of waiting. */
export function runProcess(file: string, args: string[], timeoutMs = TIMEOUT_MS) {
  return new Promise<RunResult>((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const child = spawn(file, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      // "close" waits for the pipes, which a surviving grandchild can keep open.
      finish(null);
      child.stdout.destroy();
      child.stderr.destroy();
    }, timeoutMs);
    let done = false;
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", () => finish(null));
    child.on("close", finish);
  });
}

const accounts = (): UsageAccount[] => [{ key: "default", input: {} }];

export async function discover(
  scope: UsageScope,
  run: Run = runProcess,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Promise<UsageAccount[]> {
  if (scope.kind !== "global") return [];
  const { file, args } = buildCommand("check", platform, env);
  const { code } = await run(file, args);
  return code === 0 ? accounts() : [];
}

const failure = (error: string): UsageReport => ({ status: "error", error });

/** Error texts are fixed: command output can hold sign-in URLs, emails or tokens. */
export async function readUsage(
  run: Run = runProcess,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ usage: ColabUsage } | { error: string }> {
  const { file, args } = buildCommand("usage", platform, env);
  const { code, stdout, stderr, timedOut } = await run(file, args);
  if (timedOut) return { error: "colab usage timed out." };
  if (`${stdout}\n${stderr}`.includes("authorization code")) {
    return { error: SIGN_IN_NEEDED };
  }
  if (code !== 0) return { error: "colab usage failed. Run it in a terminal to see why." };
  const usage = parseUsage(stdout);
  return usage ? { usage } : { error: "Unrecognized output from colab usage." };
}

export type UsageResult = Awaited<ReturnType<typeof readUsage>>;

/** `at` is when the reading started; `cached` marks one made for an earlier call. */
export type Reading<T> = T & { at: number; cached?: true };

/**
 * Remembers the last reading while `keep` accepts it. Concurrent calls share the reading in
 * progress. A reading that throws is not remembered, and one dated in the future (the clock went
 * back) is expired.
 */
function remember<T>(
  read: () => Promise<T>,
  now: () => number,
  keep: (value: T, age: number) => boolean,
): () => Promise<Reading<{ value: T }>> {
  let last: { value: T; at: number } | null = null;
  let pending: Promise<{ value: T; at: number }> | null = null;
  return async () => {
    if (pending) return pending;
    const at = now();
    if (last && at >= last.at && keep(last.value, at - last.at)) return { ...last, cached: true };
    pending = read()
      .then((value) => (last = { value, at }))
      .finally(() => (pending = null));
    return pending;
  };
}

export interface UsageCache {
  read(): Promise<Reading<UsageResult>>;
  /** Start of the last successful reading returned so far, or null. */
  successAt(): number | null;
}

/**
 * Each reading starts WSL on Windows, so it is repeated at once only while a runtime is active,
 * including after the first errors that follow. With no runtime, after repeated errors or when a
 * sign-in is needed, the last result is kept for `idleRecheckMs`.
 */
export function createUsageCache({
  read,
  now,
  idleRecheckMs = IDLE_RECHECK_MS,
}: {
  read: () => Promise<UsageResult>;
  now: () => number;
  idleRecheckMs?: number;
}): UsageCache {
  // Whether the last successful reading saw a runtime, and the errors since then.
  let active = false;
  let errors = 0;
  let successAt: number | null = null;
  const latest = remember(
    async () => {
      const result = await read();
      if ("usage" in result) {
        active = result.usage.assignments > 0;
        errors = 0;
      } else {
        errors++;
      }
      return result;
    },
    now,
    (result, age) => {
      if (age >= idleRecheckMs) return false;
      if ("usage" in result) return result.usage.assignments === 0;
      return !active || errors >= ERRORS_BEFORE_WAIT || result.error === SIGN_IN_NEEDED;
    },
  );
  return {
    async read() {
      const { value, ...reading } = await latest();
      if ("usage" in value) successAt = reading.at;
      return { ...value, ...reading };
    },
    successAt: () => successAt,
  };
}

/**
 * Lists the accounts without starting WSL each time: a recent successful reading proves that the
 * CLI exists, and the result of the check is kept unless it timed out (WSL can start slowly).
 */
export function createDiscovery({
  cache,
  now,
  run = runProcess,
  platform = process.platform,
  env = process.env,
  recheckMs = IDLE_RECHECK_MS,
}: {
  cache: UsageCache;
  now: () => number;
  run?: Run;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  recheckMs?: number;
}) {
  const latest = remember(
    async () => {
      let timedOut = false;
      const found = await discover(
        { kind: "global" },
        async (file, args) => {
          const result = await run(file, args);
          timedOut = result.timedOut;
          return result;
        },
        platform,
        env,
      );
      return { found, timedOut };
    },
    now,
    (check, age) => !check.timedOut && age < recheckMs,
  );
  return async (scope: UsageScope): Promise<UsageAccount[]> => {
    if (scope.kind !== "global") return [];
    const successAt = cache.successAt();
    const age = successAt === null ? null : now() - successAt;
    if (age !== null && age >= 0 && age < recheckMs) return accounts();
    return (await latest()).value.found;
  };
}

export async function fetchUsage(cache: UsageCache): Promise<UsageReport> {
  const result = await cache.read();
  if (!("usage" in result)) return failure(result.error);
  const report = toReport(result.usage);
  return result.cached && report.status === "available"
    ? { ...report, observedAt: new Date(result.at).toISOString() }
    : report;
}

/** For the alert watcher: null when the balance could not be read. */
export async function latestUsage(cache: UsageCache): Promise<ColabUsage | null> {
  const result = await cache.read();
  return "usage" in result ? result.usage : null;
}

export interface ColabUsage {
  balance: number;
  ratePerHour: number;
  assignments: number;
}

/** Reads the three lines printed by `colab usage`. Returns null if any of them is missing. */
export function parseUsage(stdout: string): ColabUsage | null {
  const balance = /^Current balance:\s*(-?\d+(?:\.\d+)?)\s+compute units/m.exec(stdout)?.[1];
  const rate = /^Usage rate:\s*(\d+(?:\.\d+)?)\/hr/m.exec(stdout)?.[1];
  const assignments = /^Active assignments:\s*(\d+)/m.exec(stdout)?.[1];
  if (balance === undefined || rate === undefined || assignments === undefined) return null;
  return {
    balance: Number(balance),
    ratePerHour: Number(rate),
    assignments: Number(assignments),
  };
}

export function toReport({ balance, ratePerHour, assignments }: ColabUsage): UsageReport {
  const details: UsageDetail[] = [
    { id: "rate", label: "Usage rate", value: `${ratePerHour.toFixed(2)} units/h` },
    {
      id: "machines",
      label: "Active machines",
      value: String(assignments),
      ...(assignments > 0 ? { tone: "warning" as const } : {}),
    },
  ];
  if (ratePerHour > 0) {
    const minutes = Math.floor((Math.max(balance, 0) / ratePerHour) * 60);
    details.push({
      id: "hours_left",
      label: "Time left at this rate",
      value: `${Math.floor(minutes / 60)} h ${minutes % 60} min`,
    });
  }
  return {
    status: "available",
    windows: [],
    balances: [{ id: "compute_units", label: "Compute units", remaining: balance, unit: "credits" }],
    details,
  };
}

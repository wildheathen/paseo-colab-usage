import { spawn } from "node:child_process";
import type {
  UsageAccount,
  UsageDetail,
  UsageReport,
  UsageScope,
} from "@getpaseo/plugin/server/usage";

const TIMEOUT_MS = 15_000;
const IDLE_RECHECK_MS = 30 * 60_000;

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
    }, timeoutMs);
    const finish = (code: number | null) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", () => finish(null));
    child.on("close", finish);
  });
}

export async function discover(
  scope: UsageScope,
  run: Run = runProcess,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Promise<UsageAccount[]> {
  if (scope.kind !== "global") return [];
  const { file, args } = buildCommand("check", platform, env);
  const { code } = await run(file, args);
  return code === 0 ? [{ key: "default", input: {} }] : [];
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
    return { error: "Sign in needed: run `colab usage` in a terminal (inside WSL on Windows)." };
  }
  if (code !== 0) return { error: "colab usage failed. Run it in a terminal to see why." };
  const usage = parseUsage(stdout);
  return usage ? { usage } : { error: "Unrecognized output from colab usage." };
}

export type UsageResult = Awaited<ReturnType<typeof readUsage>>;

/** `at` is when the reading was made; `cached` marks one made for an earlier call. */
export type Reading<T> = T & { at: number; cached?: true };

/**
 * Remembers the last reading while `keep` accepts it. Concurrent calls share the reading in
 * progress. A reading that throws is not remembered.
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
    if (last && keep(last.value, now() - last.at)) return { ...last, cached: true };
    pending = read()
      .then((value) => (last = { value, at: now() }))
      .finally(() => (pending = null));
    return pending;
  };
}

export interface UsageCache {
  read(): Promise<Reading<UsageResult>>;
}

/**
 * Each reading starts WSL on Windows, so it is repeated at once only while a runtime is active.
 * With no runtime, or after an error, the last one is kept for `idleRecheckMs`.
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
  const latest = remember(read, now, (result, age) => {
    const active = "usage" in result && result.usage.assignments > 0;
    return !active && age < idleRecheckMs;
  });
  return {
    async read() {
      const { value, ...reading } = await latest();
      return { ...value, ...reading };
    },
  };
}

/** Keeps the result of the CLI check, so that listing the accounts does not start WSL each time. */
export function createDiscovery({
  discover: check,
  now,
  recheckMs = IDLE_RECHECK_MS,
}: {
  discover: (scope: UsageScope) => Promise<UsageAccount[]>;
  now: () => number;
  recheckMs?: number;
}) {
  const latest = remember(
    () => check({ kind: "global" }),
    now,
    (_accounts, age) => age < recheckMs,
  );
  return async (scope: UsageScope): Promise<UsageAccount[]> =>
    scope.kind === "global" ? (await latest()).value : [];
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

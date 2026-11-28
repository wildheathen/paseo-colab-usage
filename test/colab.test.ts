import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCommand,
  createDiscovery,
  createUsageCache,
  discover,
  fetchUsage,
  latestUsage,
  parseUsage,
  readUsage,
  type Run,
  runProcess,
  toReport,
  type UsageResult,
} from "../server/colab";
import { startWatcher } from "../server/alerts";

const fake =
  (result: Partial<Awaited<ReturnType<Run>>>): Run =>
  async () => ({ code: 0, stdout: "", stderr: "", timedOut: false, ...result });

const fetchWith = (run: Run) =>
  fetchUsage(createUsageCache({ read: () => readUsage(run, "linux", {}), now: () => 0 }));

const errorOf = async (run: Run) => {
  const report = await fetchWith(run);
  assert.equal(report.status, "error");
  return report.status === "error" ? report.error : "";
};

test("returns a report from the command output", async () => {
  const report = await fetchWith(fake({ stdout: output }));
  assert.equal(report.status, "available");
});

test("asks to sign in without leaking the URL", async () => {
  const prompt = "Go to https://accounts.google.com/o/oauth2/auth?state=secret\nEnter the authorization code: ";
  const error = await errorOf(fake({ code: 1, stdout: prompt, stderr: "EOFError" }));
  assert.match(error, /Sign in/);
  assert.doesNotMatch(error, /https|secret/);
});

test("reports a timeout", async () => {
  assert.match(await errorOf(fake({ code: null, timedOut: true })), /timed out/);
});

test("reports a failed command without echoing its output", async () => {
  const error = await errorOf(fake({ code: 1, stderr: "token=abc user@example.com" }));
  assert.match(error, /failed/);
  assert.doesNotMatch(error, /abc|example/);
});

test("never shows a zero balance for unreadable output", async () => {
  assert.match(await errorOf(fake({ stdout: "Balance - 12" })), /Unrecognized/);
});

test("finds an account only when the CLI is present", async () => {
  const global = { kind: "global" } as const;
  assert.deepEqual(await discover(global, fake({}), "linux", {}), [{ key: "default", input: {} }]);
  assert.deepEqual(await discover(global, fake({ code: 1 }), "linux", {}), []);
  assert.deepEqual(await discover(global, fake({ code: null }), "win32", {}), []);
});

test("session scope finds nothing", async () => {
  const session = { kind: "session", provider: "claude", env: {} } as const;
  assert.deepEqual(await discover(session, fake({}), "linux", {}), []);
});

test("a missing program does not crash", async () => {
  const result = await runProcess("definitely-not-a-program-xyz", []);
  assert.equal(result.code, null);
  assert.equal(result.timedOut, false);
});

test("a hanging program is stopped", async () => {
  const result = await runProcess(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], 200);
  assert.equal(result.timedOut, true);
});

test("windows goes through wsl with the chosen distro", () => {
  const { file, args } = buildCommand("usage", "win32", {
    COLAB_USAGE_WSL_DISTRO: "Ubuntu",
    COLAB_USAGE_CLI: "/opt/my tools/colab",
  });
  assert.equal(file, "wsl.exe");
  assert.deepEqual(args.slice(0, 5), ["-d", "Ubuntu", "-e", "sh", "-c"]);
  assert.deepEqual(args.slice(-2), ["usage", "/opt/my tools/colab"]);
  assert.doesNotMatch(args[5] ?? "", /my tools/);
});

test("linux runs sh directly", () => {
  const { file, args } = buildCommand("check", "linux", {});
  assert.equal(file, "sh");
  assert.deepEqual(args.slice(-2), ["check", ""]);
});

const output = "Current balance: 289.81 compute units\nUsage rate: 1.54/hr\nActive assignments: 1\n";

test("parses the three lines", () => {
  assert.deepEqual(parseUsage(output), { balance: 289.81, ratePerHour: 1.54, assignments: 1 });
});

test("ignores surrounding warnings and CRLF", () => {
  const noisy = `Warning: something\r\n${output.replaceAll("\n", "\r\n")}A new version is available\r\n`;
  assert.equal(parseUsage(noisy)?.balance, 289.81);
});

test("returns null when a line is missing", () => {
  assert.equal(parseUsage("Current balance: 289.81 compute units\n"), null);
  assert.equal(parseUsage(""), null);
});

test("omits time left at zero rate", () => {
  const report = toReport({ balance: 599.07, ratePerHour: 0, assignments: 0 });
  assert.equal(report.status, "available");
  if (report.status !== "available") return;
  assert.deepEqual(report.balances, [
    { id: "compute_units", label: "Compute units", remaining: 599.07, unit: "credits" },
  ]);
  assert.deepEqual(report.details, [
    { id: "rate", label: "Usage rate", value: "0.00 units/h" },
    { id: "machines", label: "Active machines", value: "0" },
  ]);
});

test("shows a warning and time left while running", () => {
  const report = toReport({ balance: 289.81, ratePerHour: 1.54, assignments: 1 });
  assert.equal(report.status, "available");
  if (report.status !== "available") return;
  assert.deepEqual(report.details?.slice(1), [
    { id: "machines", label: "Active machines", value: "1", tone: "warning" },
    { id: "hours_left", label: "Time left at this rate", value: "188 h 11 min" },
  ]);
});

const MIN = 60_000;
const running = { usage: { balance: 580, ratePerHour: 10, assignments: 1 } };
const stopped = { usage: { balance: 580, ratePerHour: 0, assignments: 0 } };
const broken = { error: "colab usage timed out." };

/** A usage cache on a fake clock, counting the real readings. */
function cached(first: UsageResult) {
  const state = { now: 0, reads: 0, result: first };
  const cache = createUsageCache({
    read: async () => {
      state.reads++;
      return state.result;
    },
    now: () => state.now,
  });
  return { state, cache };
}

test("reads every time while a runtime is active", async () => {
  const { state, cache } = cached(running);
  await cache.read();
  state.now = 1;
  assert.deepEqual(await cache.read(), { ...running, at: 1 });
  assert.equal(state.reads, 2);
});

for (const [name, result] of [
  ["no runtime", stopped],
  ["an error", broken],
] as const) {
  test(`waits 30 minutes before reading again after ${name}`, async () => {
    const { state, cache } = cached(result);
    assert.deepEqual(await cache.read(), { ...result, at: 0 });
    state.now = 30 * MIN - 1;
    state.result = running;
    assert.deepEqual(await cache.read(), { ...result, at: 0, cached: true });
    assert.equal(state.reads, 1);
    state.now = 30 * MIN;
    assert.deepEqual(await cache.read(), { ...running, at: 30 * MIN });
    assert.equal(state.reads, 2);
  });
}

test("concurrent calls share one reading", async () => {
  const { state, cache } = cached(running);
  const [first, second] = await Promise.all([cache.read(), cache.read()]);
  assert.equal(state.reads, 1);
  assert.deepEqual(first, second);
  await cache.read();
  assert.equal(state.reads, 2);
});

test("a reading that throws is not kept", async () => {
  let reads = 0;
  const cache = createUsageCache({
    read: async () => {
      if (++reads === 1) throw new Error("boom");
      return stopped;
    },
    now: () => 0,
  });
  await assert.rejects(cache.read(), /boom/);
  assert.deepEqual(await cache.read(), { ...stopped, at: 0 });
});

test("only a report served from the cache says when it was read", async () => {
  const { state, cache } = cached(stopped);
  state.now = Date.UTC(2026, 10, 29, 10, 0);
  assert.deepEqual(await fetchUsage(cache), toReport(stopped.usage));
  state.now += 5 * MIN;
  assert.deepEqual(await fetchUsage(cache), {
    ...toReport(stopped.usage),
    observedAt: "2026-11-29T10:00:00.000Z",
  });
});

test("an error served from the cache is unchanged", async () => {
  const { cache } = cached(broken);
  await cache.read();
  assert.deepEqual(await fetchUsage(cache), { status: "error", ...broken });
});

test("the alert watcher and the usage panel share the cache", async () => {
  const { state, cache } = cached(stopped);
  await fetchUsage(cache);
  let timer = () => {};
  const stop = startWatcher({
    readSettings: async () => ({ enabled: true, afterMinutes: 30, repeatMinutes: 60 }),
    onSettingsChange: () => () => {},
    readUsage: () => latestUsage(cache),
    send: async () => assert.fail("must not send"),
    now: () => state.now,
    setTimer: (run) => {
      timer = run;
      return () => {};
    },
    log: () => assert.fail("must not fail"),
  });
  const tickAt = async (now: number) => {
    state.now = now;
    timer();
    await new Promise((resolve) => setImmediate(resolve));
  };
  await new Promise((resolve) => setImmediate(resolve));
  await tickAt(10 * MIN);
  await tickAt(20 * MIN);
  assert.equal(state.reads, 1);
  await tickAt(30 * MIN);
  assert.equal(state.reads, 2);
  stop();
});

test("the watcher gets nothing from a failed reading", async () => {
  assert.equal(await latestUsage(cached(broken).cache), null);
  assert.deepEqual(await latestUsage(cached(running).cache), running.usage);
});

for (const code of [0, 1]) {
  test(`remembers the CLI check for 30 minutes (exit ${code})`, async () => {
    let now = 0;
    let runs = 0;
    const find = createDiscovery({
      discover: (scope) =>
        discover(
          scope,
          async () => {
            runs++;
            return { code, stdout: "", stderr: "", timedOut: false };
          },
          "linux",
          {},
        ),
      now: () => now,
    });
    const global = { kind: "global" } as const;
    const expected = code === 0 ? [{ key: "default", input: {} }] : [];
    const both = await Promise.all([find(global), find(global)]);
    assert.deepEqual(both, [expected, expected]);
    now = 30 * MIN - 1;
    assert.deepEqual(await find(global), expected);
    assert.equal(runs, 1);
    assert.deepEqual(await find({ kind: "session", provider: "claude", env: {} }), []);
    now = 30 * MIN;
    assert.deepEqual(await find(global), expected);
    assert.equal(runs, 2);
  });
}

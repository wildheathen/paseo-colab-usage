import assert from "node:assert/strict";
import { test } from "node:test";
import { alertSettings } from "../shared/settings";
import { evaluate, idle, startWatcher, type WatcherDeps } from "../server/alerts";

const MIN = 60_000;
const config = { enabled: true, afterMinutes: 30, repeatMinutes: 60 };
const running = { balance: 580, ratePerHour: 10, assignments: 1 };
const stopped = { balance: 580, ratePerHour: 0, assignments: 0 };

test("the alert is off by default", () => {
  assert.deepEqual(alertSettings.schema.parse({}), {
    enabled: false,
    afterMinutes: 30,
    repeatMinutes: 60,
  });
});

test("alerts only after the threshold", () => {
  const first = evaluate(idle, running, 0, config);
  assert.equal(first.alert, null);
  assert.equal(evaluate(first.state, running, 29 * MIN, config).alert, null);
  const due = evaluate(first.state, running, 30 * MIN, config);
  assert.deepEqual(due.alert, {
    title: "Colab machine still running",
    body: "Running for at least 30 min. Active machines: 1. 10.00 units/h, 580.00 units left.",
  });
});

test("repeats only after the repeat interval", () => {
  const sent = { activeSince: 0, lastAlertAt: 30 * MIN };
  assert.equal(evaluate(sent, running, 89 * MIN, config).alert, null);
  assert.notEqual(evaluate(sent, running, 90 * MIN, config).alert, null);
});

test("no machine resets the count", () => {
  assert.deepEqual(
    evaluate({ activeSince: 0, lastAlertAt: 30 * MIN }, stopped, 40 * MIN, config).state,
    idle,
  );
});

/** A watcher on a fake clock: `tick` runs the pending timer at its due time. */
function harness(options: Partial<typeof config> = {}) {
  let now = 0;
  let timer: { run: () => void; delay: number } | null = null;
  let settings = { ...config, ...options };
  let changed = () => {};
  const sent: string[] = [];
  const state = { reads: 0, usage: running as typeof running | null, sendStatus: "sent" };
  const deps: WatcherDeps = {
    readSettings: async () => settings,
    onSettingsChange: (listener) => {
      changed = listener;
      return () => {};
    },
    readUsage: async () => {
      state.reads++;
      return state.usage;
    },
    send: async ({ body }) => {
      if (state.sendStatus === "throw") throw new Error("offline");
      if (state.sendStatus === "sent") sent.push(body);
      return { status: state.sendStatus as "sent", notificationId: "n" };
    },
    now: () => now,
    setTimer: (run, delay) => {
      const mine = { run, delay };
      timer = mine;
      return () => {
        if (timer === mine) timer = null;
      };
    },
    log: () => {},
  };
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const stop = startWatcher(deps);
  return {
    sent,
    state,
    stop,
    settle,
    delay: () => timer?.delay ?? null,
    async tick() {
      const due = timer!;
      timer = null;
      now += due.delay;
      due.run();
      await settle();
    },
    async update(next: Partial<typeof config>) {
      settings = { ...settings, ...next };
      changed();
      await settle();
    },
    now: () => now,
  };
}

test("runs nothing while switched off", async () => {
  const watcher = harness({ enabled: false });
  await watcher.settle();
  assert.equal(watcher.state.reads, 0);
  assert.equal(watcher.delay(), null);
});

test("checks at once, then alerts exactly at the threshold and repeats", async () => {
  const watcher = harness();
  await watcher.settle();
  assert.equal(watcher.state.reads, 1);
  assert.equal(watcher.delay(), 10 * MIN);
  for (let i = 0; i < 3; i++) await watcher.tick();
  assert.equal(watcher.now(), 30 * MIN);
  assert.equal(watcher.sent.length, 1);
  while (watcher.now() < 90 * MIN) await watcher.tick();
  assert.equal(watcher.sent.length, 2);
});

test("checks more often for a short threshold", async () => {
  const watcher = harness({ afterMinutes: 5 });
  await watcher.settle();
  assert.equal(watcher.delay(), 5 * MIN);
});

test("a failed reading keeps the count", async () => {
  const watcher = harness();
  await watcher.settle();
  watcher.state.usage = null;
  await watcher.tick();
  watcher.state.usage = running;
  await watcher.tick();
  await watcher.tick();
  assert.equal(watcher.sent.length, 1);
});

for (const status of ["rate_limited", "throw"]) {
  test(`retries a notification that was not sent (${status})`, async () => {
    const watcher = harness({ afterMinutes: 5 });
    await watcher.settle();
    watcher.state.sendStatus = status;
    await watcher.tick();
    watcher.state.sendStatus = "sent";
    await watcher.tick();
    assert.equal(watcher.sent.length, 1);
  });
}

test("switching off stops the timer and forgets the count", async () => {
  const watcher = harness();
  await watcher.settle();
  await watcher.tick();
  await watcher.update({ enabled: false });
  assert.equal(watcher.delay(), null);
  await watcher.update({ enabled: true });
  await watcher.tick();
  await watcher.tick();
  assert.equal(watcher.sent.length, 0);
});

test("changing settings leaves a single timer chain", async () => {
  const watcher = harness();
  await watcher.settle();
  await watcher.update({ repeatMinutes: 15 });
  const reads = watcher.state.reads;
  await watcher.tick();
  assert.equal(watcher.state.reads, reads + 1);
});

test("retries when the settings cannot be read", async () => {
  const delays: number[] = [];
  const stop = startWatcher({
    readSettings: async () => {
      throw new Error("not ready");
    },
    onSettingsChange: () => () => {},
    readUsage: async () => assert.fail("must not run"),
    send: async () => assert.fail("must not send"),
    now: () => 0,
    setTimer: (_run, delay) => {
      delays.push(delay);
      return () => {};
    },
    log: () => {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(delays, [MIN]);
  stop();
});

test("stop cancels the timer", async () => {
  const watcher = harness();
  await watcher.settle();
  watcher.stop();
  assert.equal(watcher.delay(), null);
});

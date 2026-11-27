import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCommand, discover, fetchUsage, parseUsage, type Run, runProcess, toReport } from "../server/colab";

const fake =
  (result: Partial<Awaited<ReturnType<Run>>>): Run =>
  async () => ({ code: 0, stdout: "", stderr: "", timedOut: false, ...result });

const errorOf = async (run: Run) => {
  const report = await fetchUsage({}, run, "linux", {});
  assert.equal(report.status, "error");
  return report.status === "error" ? report.error : "";
};

test("returns a report from the command output", async () => {
  const report = await fetchUsage({}, fake({ stdout: output }), "linux", {});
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

# Colab Usage Plugin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a Paseo usage source that shows the Google Colab compute-unit balance, hourly rate and active machines.

**Architecture:** a server-only plugin. `server/colab.ts` runs `colab usage` (through WSL on Windows) and turns its text into a `UsageReport`; `index.server.ts` registers it.

**Tech Stack:** TypeScript, `@getpaseo/plugin` 0.18.0, zod 4, `node:test` run with `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-27-colab-usage-design.md`

## Global Constraints
- Plugin id `colab-usage`; `requirements.paseo` is `>=0.11.0`.
- Read only: the single subcommands run are `usage` and a presence check.
- stdin closed; command timeout 15000 ms.
- No tokens, authorization URLs, emails or user paths in reports, logs or the repository.
- UI strings and README in English.

## Review Focus
- Not signed in (the CLI prints a Google URL and asks for a code): a "sign in" error, never the URL.
- Warnings printed around the three lines: still parsed.
- WSL or the CLI missing: no card, no crash.
- Command hangs: a timeout error within 15 s.
- Output format changed: an explicit error, never a zero balance.

### Task 1: Parsing and report

**Files:** Create `package.json`, `tsconfig.json`, `paseo-plugin.json`, `.gitignore`, `server/colab.ts`, `test/colab.test.ts`.

**Interfaces (produces):**
- `parseUsage(stdout: string): { balance: number; ratePerHour: number; assignments: number } | null`
- `toReport(usage): UsageReport`: balance `{id:"compute_units", label:"Compute units", remaining, unit:"credits"}`; details `rate` ("Usage rate", "1.54 units/h"), `machines` ("Active machines", "1", tone `warning` if > 0), and `hours_left` ("Time left at this rate", "188 h 12 min") only when rate > 0.

- [ ] Write tests: `parses the three lines` (`289.81`, `1.54`, `1`), `ignores surrounding warnings`, `returns null when a line is missing`, `omits hours left at zero rate`, `shows hours left when running`.
- [ ] Run `npm test`; expect FAIL (module missing).
- [ ] Implement both functions.
- [ ] Run `npm test` and `npm run typecheck`; expect PASS.
- [ ] Commit.

### Task 2: Running the command and registering

**Files:** Modify `server/colab.ts`, `test/colab.test.ts`; create `index.server.ts`, `icon.svg`.

**Interfaces:**
- `buildCommand(action: "check" | "usage", platform: NodeJS.Platform, env: NodeJS.ProcessEnv): { file: string; args: string[] }`. The CLI is `COLAB_USAGE_CLI` if set, else `colab` on PATH, else `$HOME/.local/bin/colab`. On `win32` it runs via `wsl.exe`, adding `-d <COLAB_USAGE_WSL_DISTRO>` if set. Values go as positional arguments, never interpolated into the script.
- `type Run = (file: string, args: string[]) => Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>`
- `discover(scope, run?, platform?, env?)`: `[]` unless scope is `global` and the check exits 0; else `[{ key: "default", input: {} }]`.
- `fetchUsage(input, run?, platform?, env?): Promise<UsageReport>`: errors are `{status:"error", error}` with fixed texts for timeout, sign-in needed (output contains `authorization code`), other failure, unreadable output.

- [ ] Write tests for each Review Focus line, plus `windows goes through wsl with distro`, `linux runs sh directly`, `session scope finds nothing`.
- [ ] Run `npm test`; expect FAIL.
- [ ] Implement with `spawn`, `stdio: ["ignore","pipe","pipe"]`, `windowsHide: true`; register source id `colab`, label `Google Colab`.
- [ ] Run `npm test` and `npm run typecheck`; expect PASS.
- [ ] Commit.

### Task 3: Documentation and live check

**Files:** Create `README.md`, `OVERVIEW.md`.

- [ ] README: unofficial; requirements; WSL setup (untested by Google); sign-in command; plaintext token option with its scopes, risk and revocation; env variables; tested only on Windows + WSL; plugins are unsandboxed. OVERVIEW: no install commands.
- [ ] Run the real command in WSL after sign-in; compare with the Colab page and check a second run asks no code.
- [ ] Enable plugins in Paseo (already approved), `paseo plugin install <project folder>`, `paseo plugin ls` shows `running`; check the card in Usage.
- [ ] Commit.

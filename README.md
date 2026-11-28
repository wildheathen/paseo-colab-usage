# Colab usage for Paseo

*In memory of Renato Balestra, who aimed true. May his arrows still be flying.*

Shows your Google Colab compute units in Paseo under **Usage**: balance, hourly rate, active
machines and, while something is running, the time left at that rate.

Unofficial. Not affiliated with Google or Paseo. It only reads: it never creates, stops or
changes Colab machines.

## How it works
The plugin runs Google's [`google-colab-cli`](https://github.com/googlecolab/google-colab-cli)
command `colab usage` on the daemon machine and parses its text. That command reads an internal
Colab endpoint, so it can change or stop working at any time.

The command runs on every refresh only while a machine is active. With no active machine, or after
an error, the last result is kept for 30 minutes, so a newly started machine (or a sign-in just
completed) can take up to 30 minutes to appear. While a machine is active, a failed reading is
repeated at the next refresh; after 3 failures in a row, or when a sign-in is needed, it waits 30
minutes. The check that the command exists is also kept for 30 minutes, unless it timed out.

## Active machine alert
Optional and **off by default**. Turn it on in **Settings > Plugins > Colab usage** (cog icon).

| Setting | Choices | Default |
|---|---|---|
| First alert after | 5, 15, 30, 60, 120 minutes | 30 |
| Repeat every | 15, 30, 60, 120 minutes | 60 |

While it is on, the daemon checks Colab every 10 minutes (sooner when an alert is due) and sends
a Paseo notification if a machine stays active. With no active machine, `colab usage` runs at most
every 30 minutes. It never stops a machine.

Limits: it works only while the Paseo daemon runs, and the time is counted from the first check
that saw the machine (up to 30 minutes after its start). Do not rely on it as your only safeguard
against spending units. Notifications can be muted in **Settings > Notifications**.

## Requirements
- Paseo 0.18 or later (tested on 0.18.0)
- `google-colab-cli` (tested with 0.8.0), signed in
- Linux or macOS. On Windows, install it inside WSL. Google does not list Windows or WSL as
  supported. Only Windows with WSL (Ubuntu 22.04) has been tested; native Linux and macOS have not.

## Set up the CLI
In a Linux or macOS shell (or inside WSL), with [uv](https://docs.astral.sh/uv/):

```bash
uv tool install google-colab-cli==0.8.0
colab usage
```

The first run prints a Google link and asks for a code. Run it a second time: it should print the
balance without asking again. If `colab` is not found, use `~/.local/bin/colab`.

### If it asks for the code every time
The CLI stores the sign-in token in the system keyring. WSL and headless Linux usually have none.
One option is a plain text keyring:

```bash
uv tool install google-colab-cli==0.8.0 --with keyrings.alt --force
```

**Understand the risk first.** The token is then stored unencrypted in
`~/.local/share/python_keyring/keyring_pass.cfg`. Programs running as your user can read it
(on WSL this includes programs running as your Windows user). The CLI asks for broad access:
your profile and email, **Google Cloud (`cloud-platform`)**, Colab, and Drive files created or
opened with the app. You can revoke it at <https://myaccount.google.com/permissions>.

## Add it to Paseo
Enable plugins in **Settings > Plugins**, then run on the daemon machine:

```bash
paseo plugin install github:wildheathen/paseo-colab-usage
```

Plugins are trusted code without a sandbox: they can access files, processes, credentials and the
network of the daemon machine. Read the code first. The code is in the `index.*` files and in
`client/`, `server/` and `shared/`.

## Options
Environment variables of the Paseo daemon. Restart Paseo after changing them.

| Variable | Use |
|---|---|
| `COLAB_USAGE_CLI` | Full path of the `colab` command (a path inside WSL on Windows) |
| `COLAB_USAGE_WSL_DISTRO` | WSL distribution to use, if not the default one |

## Troubleshooting
| What you see | What to do |
|---|---|
| No Google Colab card | The command was not found. Check it in a terminal, or set `COLAB_USAGE_CLI`, then refresh Usage after 30 minutes or reload the plugin. |
| Sign in needed | Run `colab usage` in a terminal and complete the sign-in. The card updates within 30 minutes, or after a plugin reload. |
| Timed out | WSL or the network was slow. It is read again after 30 minutes (sooner while a machine is active), or after a plugin reload. |
| Unrecognized output | The CLI changed its output. Use version 0.8.0 or open an issue. |

## Develop
```bash
npm install
npm test
npm run typecheck
```

## License
Copyright (C) 2026 wildheathen. Released under the [GNU General Public License v3.0](LICENSE),
without any warranty.

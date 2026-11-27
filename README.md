# Colab usage for Paseo

Shows your Google Colab compute units in Paseo under **Usage**: balance, hourly rate, active
machines and, while something is running, the time left at that rate.

Unofficial. Not affiliated with Google or Paseo. It only reads: it never creates, stops or
changes Colab machines.

## How it works
The plugin runs Google's [`google-colab-cli`](https://github.com/googlecolab/google-colab-cli)
command `colab usage` on the daemon machine and parses its text. That command reads an internal
Colab endpoint, so it can change or stop working at any time.

## Requirements
- Paseo 0.11 or later (tested on 0.18.0)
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
Enable plugins in **Settings > Plugins**, then install this repository or a local copy of it.

Plugins are trusted code without a sandbox: they can access files, processes, credentials and the
network of the daemon machine. Read the code first. All of it is in `index.server.ts` and
`server/colab.ts`.

## Options
Environment variables of the Paseo daemon. Restart Paseo after changing them.

| Variable | Use |
|---|---|
| `COLAB_USAGE_CLI` | Full path of the `colab` command (a path inside WSL on Windows) |
| `COLAB_USAGE_WSL_DISTRO` | WSL distribution to use, if not the default one |

## Troubleshooting
| What you see | What to do |
|---|---|
| No Google Colab card | The command was not found. Check it in a terminal, or set `COLAB_USAGE_CLI`, then refresh Usage. |
| Sign in needed | Run `colab usage` in a terminal and complete the sign-in. |
| Timed out | WSL or the network was slow. Refresh. |
| Unrecognized output | The CLI changed its output. Use version 0.8.0 or open an issue. |

## Develop
```bash
npm install
npm test
npm run typecheck
```

# Colab usage

Shows Google Colab compute units under Usage: balance, hourly rate, active machines and the time
left while something is running.

An optional alert, off by default, sends a Paseo notification when a machine stays active. Turn it
on in the plugin settings. While on, it checks Colab every 10 minutes or sooner. It works only
while the Paseo daemon runs and never stops a machine.

`colab usage` runs on every check only while a machine is active. Otherwise it runs at most every
30 minutes, so a newly started machine can take up to 30 minutes to appear.

## How it works

It runs the `colab usage` command of Google's google-colab-cli on the daemon machine, through WSL
on Windows, and reads its output. It is unofficial and only reads.

## Setup

You need Paseo 0.18 or later and google-colab-cli 0.8.0, signed in. It works on Linux and macOS,
and on Windows through WSL. Only Windows with WSL has been tested.

## Data and limits

The plugin does not read or store tokens, and sends no data anywhere itself. The command contacts
Google with your sign-in. On systems without a keyring, storing that sign-in may need a plain text
file: read the README first. The command relies on an internal Google endpoint and can stop
working.

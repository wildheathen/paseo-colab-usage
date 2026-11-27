# Colab usage

Shows Google Colab compute units under Usage: balance, hourly rate, active machines and the time
left while something is running.

## How it works

It runs the `colab usage` command of Google's google-colab-cli on the daemon machine, through WSL
on Windows, and reads its output. It is unofficial and only reads.

## Setup

You need Paseo 0.11 or later and google-colab-cli 0.8.0, signed in. It works on Linux and macOS,
and on Windows through WSL. Only Windows with WSL has been tested.

## Data and limits

The plugin does not read or store tokens, and sends no data anywhere itself. The command contacts
Google with your sign-in. On systems without a keyring, storing that sign-in may need a plain text
file: read the README first. The command relies on an internal Google endpoint and can stop
working.

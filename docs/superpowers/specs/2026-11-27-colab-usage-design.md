# Paseo plugin: Google Colab usage

## Purpose
Show in Paseo under **Usage** the Colab compute-unit balance, the hourly rate and the active
machines, so that a machine left running is noticed right away. Others must be able to use the
plugin too (public repository, later and only with the author's consent).

## Goals and non-goals
- Shows: balance, hourly rate, active machines, and the estimated time left when the rate is > 0.
- Read only: it never creates, stops or changes machines.
- Handles no tokens: the sign-in belongs to `google-colab-cli`.
- No personal data or user-specific paths in the repository.

## Approaches considered
1. **Run `colab usage` and read its text** (chosen): official tool, no token handled by the
   plugin. The text format can change between versions.
2. Call Google's internal endpoint directly: requires handling tokens.
3. Scrape the Colab web page: fragile.

## Constraints
- Paseo 0.11 or later for usage sources; raised to 0.18 by the active machine alert. Verified with 0.18.0.
- `google-colab-cli` 0.8.0: Linux and macOS. On Windows it runs through WSL (not declared as
  supported by Google).
- No card if the tool is not installed.
- The command must not wait for input (stdin closed) and must finish within 15 seconds (Paseo
  allows 20 seconds for each fetch).
- WSL has no keyring: the user chose to store the token in a plain text file (`keyrings.alt`).
  The README must say so, with the risk and how to revoke access.

## Left to the implementer
- Environment variables to choose the WSL distribution and the command path.
- Error texts.

## To verify live
- The `colab usage` format (read in the 0.8.0 source before implementation).
- That the token file saved at sign-in is read again without asking to sign in.

Both were verified on Windows with WSL on 2026-11-27, with no machine running.

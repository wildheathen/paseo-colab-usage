# Changelog

All notable changes to this plugin are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed
- While no Colab runtime is active, the compute units are read at most every 30 minutes, for the Usage panel and for the alert alike; while one is active they are read as before. A runtime started in the meantime can show up to 30 minutes late. Readings served from memory show the time they were taken.
- The check for the `colab` command is remembered for 30 minutes, and skipped when a reading succeeded in that time.

### Fixed
- A reading that fails while a runtime is active is retried at the next check instead of waiting 30 minutes (after three failures in a row, or when a new sign-in is needed, it waits).
- A reading that times out always ends, even if WSL does not close.

## [0.2.0] - 2026-11-27

### Added
- Optional alert when a Colab machine keeps running.

## [0.1.0] - 2026-11-27

### Added
- Google Colab compute units, usage rate and time left in the Paseo Usage panel, read with `colab usage` (inside WSL on Windows).

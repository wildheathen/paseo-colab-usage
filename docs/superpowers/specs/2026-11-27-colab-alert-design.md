# Active machine alert

## Purpose
Warn when a Colab machine has been left running, so compute units are not wasted.

## Behaviour
- A plugin setting turns it on. It is **off by default**; while off, no background command runs.
- Settings (host scope): alert after 5, 15, **30**, 60 or 120 minutes; repeat every 15, 30,
  **60** or 120 minutes.
- While on, the daemon runs `colab usage` every 10 minutes, sooner when an alert is due or the
  threshold is shorter.
- With at least one active machine for the threshold, a Paseo notification is sent, then repeated.
  Zero machines resets the count.
- A failed reading changes nothing. A notification that was not sent is retried at the next check.
- It never stops a machine.

## Limits
- Works only while the Paseo daemon runs. Time is counted from the first check that saw the
  machine, so it restarts with the daemon or when the alert is switched on.
- Needs Paseo 0.18 (plugin notifications).

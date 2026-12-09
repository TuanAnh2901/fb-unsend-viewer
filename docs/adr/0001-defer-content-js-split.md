# ADR 0001 — Defer splitting content.js

Status: Accepted (2026-11-06)

## Context

`content.js` is ~4579 lines and mixes storage/upsert, E2EE revoke linking,
row/thread analysis, scan engine, community restore, renderers, observer boot.
Candidate 5 of the architecture review proposed splitting it into
`record-store.js`, `restore-renderer.js`, `scan-engine.js`.

## Decision

Defer the split until a test harness exists. The module shares state through
global WeakMaps (`domRowMessages`), chrome.storage callbacks, and closure
variables (`unsentMessagesList`, `messagesById`). Splitting now risks
silent regressions with no automated way to catch them.

## Consequences

- Keep `content.js` as-is; new helpers go in shared files (e.g. dash-utils.js)
  included before it, not inside it.
- Revisit when: (a) a unit-test harness is added, or (b) a second feature
  needs the same store/renderer seam (two adapters = real seam).

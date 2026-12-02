# 8. A fast loop every turn, the final verification once

Date: 2026-12-03 · Status: accepted

## Context

After 0007 the steps depended on the change, but not on when in the change they ran. The Stop gate
judged every turn that touched a lane as if the change were finished: the whole `run-verify` (for a
frontend lane: Playwright screenshots at three widths, the e2e journeys, inspect; on a phone:
simulators), and for standard and strict changes a fresh review and the evidence pack. All of it is
bound to the content hash, so the next edit threw it away. A change built over five turns paid for
five screenshot runs and five reviews, of which only the last meant anything. The UI checks were the
slowest and the most wasted: a screenshot of a screen that is still moving judges nothing.

## Decision

- A check can be marked `"stage": "final"` in `.verify/config.json`. The template marks the slow
  checks that judge a finished change: `look`, `functional`, `inspect`, `security` (and the
  simulator checks of a React Native lane).
- `run-verify.mjs --fast` skips them and records the lane as `fast`. A full run records `pass`.
- The Stop gate (default `enforce`) blocks a turn only when the touched lanes' fast checks are
  missing, failing or stale. What the final verification still lacks (final checks, review,
  acceptance, evidence) is shown to the person as a message, not blocked, and logged as
  `final-pending`. `DX_WORKFLOW_GATE=full` keeps the 0.7 behaviour.
- The final verification happens once, in the workflow's Verify step: the full run, then the review
  by level. `review-brief.mjs` refuses a `fast` run; `make-evidence.mjs` marks it "not ready".
- The prototype step (frontend `build.md`) stays early: picking a structure is a design decision,
  not verification.

## Consequences

A turn costs the fast checks only. A change can end a turn, or a session, without its final
verification; the person sees that in the gate's message, the evidence pack says "not ready", the
commit stamp says `Verified: none`, and CI reruns every check, so nothing unverified reaches a merge
unnoticed. What is lost is the guarantee that the agent itself ran the review before saying "done";
the workflow skill tells it to say so plainly, and `full` restores the guarantee for teams that want it.
A project whose config has no `stage` marks behaves as before: `--fast` runs everything.

---
name: verify-pasqal-submission
description: >-
  Run and update OpenQuantum's TLA+ formal model check for Pasqal Cloud paid
  QPU idempotent submission, unknown-outcome recovery, open-batch append
  reservations, and close/cancel control acknowledgment
  (.agents/skills/pasqal-experiments/scripts/workflow.py, protocols E01 and
  E02). Use before merging any change to submit(), recover(), control(),
  save_receipt(), load_receipt(), clear_pending(), or mutation_lock().
---

# Verify Pasqal Cloud Submission, Recovery, and Control (TLA+ / TLC)

This skill exhaustively checks every reachable crash, timeout, retry, recovery, append, and close/cancel interleaving (within stated bounds) of OpenQuantum's Pasqal Cloud workflow (`STATE_LIFECYCLES.md` protocols E01 and E02) in `.agents/skills/pasqal-experiments/scripts/workflow.py`.

## Sync Status and Coverage Record

- **Last confirmed sync commit**: `9967eb9f985beedbb0009c79ab261b9307f5e1a7`
- **Model**: [PasqalSubmission.tla](../../../verification/pasqal-submission/PasqalSubmission.tla)
- **Config**: [PasqalSubmission.cfg](../../../verification/pasqal-submission/PasqalSubmission.cfg)
- **Plain-language view**: [PasqalSubmission.view.mjs](../../../verification/pasqal-submission/PasqalSubmission.view.mjs)
- **Runner**: [check.mjs](../../../verification/pasqal-submission/check.mjs) (pinned `tla2tools.jar` `v1.7.4` + Java 11+)

### Covered Files and Functions

Run `git diff --name-only 9967eb9f985beedbb0009c79ab261b9307f5e1a7..HEAD` (plus `git status --short`). This check applies whenever a change touches any of the functions below or adds a new caller writing under `OPENQUANTUM_PASQAL_STATE_ROOT` (`requests/`, `pending-batches/`, `locks/`):

- [.agents/skills/pasqal-experiments/scripts/workflow.py](../../../.agents/skills/pasqal-experiments/scripts/workflow.py)
  - `state_path` (lines 68-73), `mutation_lock` (lines 76-83)
  - `claim_for` (lines 337-340), `save_receipt` (lines 343-352), `load_receipt` (lines 355-362), `clear_pending` (lines 365-368)
  - `submit` (`create_batch` and `add_jobs` append paths, lines 371-451)
  - `recover` (lines 454-496), `control` (`close` / `cancel`, lines 499-518)

## Properties Checked

1. **`NoDuplicateCloudSubmission`** (E01)
   - *Guarantee*: Each `request_id` triggers at most one `sdk.create_batch` or `sdk.add_jobs` call on Pasqal Cloud, including across retries with copied plans or alternate receipt paths, crashes, and `recover()`.
   - *Harm*: Retrying after a network timeout or copying a plan buys paid QPU shots twice.
2. **`ClaimDurableBeforeSend`** (E01)
   - *Guarantee*: No `sdk.create_batch` or `sdk.add_jobs` call executes unless the permanent `requests/<request_id>` claim (and `pending-batches/<batch_id>` for appends) is already durably persisted with `send_attempted = True`.
   - *Harm*: A crash mid-HTTP call leaves no durable claim record, permitting a later retry to double-submit paid cloud work.
3. **`NoConcurrentAppendWhilePending`** (E02)
   - *Guarantee*: A second append request never invokes `sdk.add_jobs` on a batch while an earlier append owns an unresolved `pending-batches/<batch_id>` reservation.
   - *Harm*: Overlapping appends corrupt job-to-scan mapping or duplicate jobs on an open batch whose previous append outcome is unknown.
4. **`RecoverNeverSubmitsAndPreservesClaim`** (E01)
   - *Guarantee*: `recover()` never submits new cloud batches/jobs, never deletes a `requests/<request_id>` claim, and never marks a `send_attempted = True` request as `not_submitted`.
   - *Harm*: Recovery could either trigger unexpected cloud charges or misclassify an already-dispatched QPU job as unsent.
5. **`SubmittedRequiresAuthoritativeMapping`** (E01)
   - *Guarantee*: No authoritative claim record reaches `state = "submitted"` without a recorded `batch_id` and verified matching cloud jobs.
   - *Harm*: Downstream `harvest()` or `analyze()` could read wrong scan points or fail silently on unmapped cloud jobs.
6. **`ControlResponseRequiresCloudAck`** (E02)
   - *Guarantee*: `record["control"]["state"] = "response_received"` is persisted only after `sdk.close_batch` / `sdk.cancel_batch` actually returns a response; a failure or crash after `"requested"` leaves `"requested"`.
   - *Harm*: Local receipts falsely claim a paid batch was cancelled or closed when the control RPC never succeeded.
7. **`TypeOK` and `NoDeadlock`**
   - *Guarantee*: Every modeled state stays within its domain and every path reaches a quiescent state without lock-ordering deadlock (`request_id` then `batch_id`).

## Baseline Result at Sync Commit `9967eb9f`

At commit `9967eb9f` (covered file unchanged since `3f0f0537`; line citations refreshed in `PasqalSubmission.tla` and this skill), **all 8 checks pass (`exit 0`)** across all **333 distinct reachable states** (1,542 generated, depth 17, ~0s): `TypeOK`, `NoDuplicateCloudSubmission`, `ClaimDurableBeforeSend`, `NoConcurrentAppendWhilePending`, `RecoverNeverSubmitsAndPreservesClaim`, `SubmittedRequiresAuthoritativeMapping`, `ControlResponseRequiresCloudAck`, and `NoDeadlock`.

## How to Run

1. **Read every TLA+ result with the pstack `/statechart` skill.**
   Invoke `/statechart` on `verification/pasqal-submission/PasqalSubmission.tla` using config `verification/pasqal-submission/PasqalSubmission.cfg` and plain-language view `verification/pasqal-submission/PasqalSubmission.view.mjs`, writing output to a temporary scratch folder outside the repository. Because the state space is 333 states (within `/statechart`'s 500-state chart budget), `/statechart` also draws the state transition diagram.
2. **Direct TLC command** (<1s, zero files written to the repo):
   ```sh
   node verification/pasqal-submission/check.mjs
   ```
   Check a single invariant:
   ```sh
   node verification/pasqal-submission/check.mjs --invariant NoDuplicateCloudSubmission
   ```
   If `tla2tools.jar` or Java is missing, `check.mjs` prints the exact pinned `mise install` command (Java + `tla2tools.jar` `v1.7.4` with SHA-256 verification) or accepts `TLA2TOOLS` and `JAVA` environment variables.
3. **Companion real-code tests**:
   ```sh
   node --test tests/pasqal-experiments.test.mjs
   ```

## Workflow When Changing Covered Code

1. **Check whether your change touches covered steps.** Compare your diff against `PasqalSubmission.tla`: did you change `write(..., new=True)` ordering, `send_attempted` timing, `pending-batches` creation/clearing, `except BaseException:` state transitions, `recover()` `send_attempted` branching, or `control()` `requested` -> `response_received` persistence?
2. **Update the model from the changed code first, never from TLC output.** Keep every durable file write and every cloud SDK call as its own action so crashes between disk persistence and HTTP calls stay exposed. Only change an invariant if the product contract changed intentionally (and cite PR/test/doc evidence).
3. **Rerun TLC and inspect with `/statechart`.**
4. **Tell a real bug from a modeling error:** Replay every trace step against real `workflow.py` (`submit`, `recover`, `control`) with a mock SDK object in a scratch Python test before treating a failure as a product bug.
5. **Confirm a passing check can still fail:** Temporarily break a guard in a scratch copy (for example clearing `pending-batches` on `outcome_unknown`, omitting the `claimExists` check on retry, or marking `response_received` before cloud response) and confirm TLC catches it, then revert the scratch break.
6. **Advance the sync commit only after verification matches the new code.** For catching up after changes that skipped this skill, use `/maintain-formal-verification-skill`.

## Scope, Bounds, and What Is Not Covered

- **Bounds**: 1 initial `create_batch` request (`r1` creating batch `b1`), 2 competing `add_jobs` append requests (`r2`, `r3`) on `b1`, 1 `control` (`close`/`cancel`) command on `b1`, crash at any submit step, uncertain cloud timeouts (reached cloud vs not reached), retry attempts, and `recover()`. Complete state space at sync commit `9967eb9f` is 333 distinct states (depth 17).
- **Assumptions**:
  - `write(..., new=True)` uses `os.link` + `fsync` to enforce atomic exclusive creation, and `mutation_lock` (`os.link`) provides mutual exclusion per identity (locks are conservative and never auto-reclaimed).
  - `match_jobs` uniquely matches serialized sequence digests and shot counts against `plan["rows"]`, and `create_batch` attaches tag `oq-request:<request_id>`.
- **Not covered by this model**:
  - `prepare()` AST validation (`module()`), `local_run()`, `harvest()` bitstring decoding, `analyze()` bootstrap statistics, or `plot()`.
  - Multi-batch (>1 parent batch) interactions, cloud-side job eviction or partial job creation inside a single `add_jobs` HTTP call, or stale `locks/` manual operator intervention.

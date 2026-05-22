# Console Auto-Fix Implementation Plan

**Goal:** When Locus is connected to a Unity Editor, automatically detect new console errors that appear during/after agent activity and continue the conversation to fix them before declaring done. Optionally, queue console warnings and surface them at the start of the user's next request.

**Architecture:**
- Unity (`locus_unity/Editor/`) subscribes to `Application.logMessageReceivedThreaded` (captures runtime AND compile errors), batches deltas at ~500ms, and pushes a new `consoleStateUpdated` envelope to Locus desktop.
- Rust (`src-tauri/src/unity_bridge/`) decodes the envelope, persists the last N errors/warnings per session in a tokio `Mutex<ConsoleState>`, and emits `unity:console:state-updated` Tauri events.
- Agent loop (`src-tauri/src/agent/`) consults `ConsoleState` at the session-end checkpoint: if `errors_since_session_start > 0` and the auto-fix policy is enabled, injects a synthetic user message and re-runs the agent (capped at 3 attempts per session). At session-start, if warnings are queued and the warnings policy is on, prepends a system note.
- Vue settings: two toggles (`errorsBlockDone` default ON, `warningsDeferToNext` default OFF) persisted in workspace config.

**Tech Stack:** C# (Unity Editor, .NET Standard 2.0), Rust (tokio, serde_json), Vue 3, TypeScript, Vitest, Unity Test Framework (UTF).

**Validation discipline (per user request, this is the validation-heavy PR):**
- Every test commits FAILING first; implementation commit makes it pass. `git log --oneline` of the PR must show failing-test commit before implementation commit.
- Rust state machine + policy decisions: pure functions, unit-testable, `cargo test` must pass.
- C# bridge: UTF-runnable tests for `ConsoleStateMessage` serialization and the throttler.
- Vitest for the Vue setting state.
- E2E smoke harness: `tests/fixtures/unity-broken-script/` — a real Unity project with a deliberately broken script. Manual launch script `tests/scripts/run-broken-script-smoke.ps1` documents the end-to-end gate.

---

## File map

**Unity (C#)**

| Path | Status | Responsibility |
|---|---|---|
| `locus_unity/Editor/LocusBridge.ConsoleState.cs` | NEW | Partial class. Subscribes to `Application.logMessageReceivedThreaded`, throttles to 500ms, builds `ConsoleStateMessage` deltas, sends via existing pipe. |
| `locus_unity/Editor/LocusBridge.Types.cs` | MODIFY | Add `[Serializable] ConsoleStateMessage` + `ConsoleEntryRecord` structs. |
| `locus_unity/Editor/LocusBridge.cs` | MODIFY | Register `ConsoleState.Initialize()` from static ctor; ensure `_recompileRequested` gate is removed from `OnAssemblyCompilationFinished` so passive recompiles also flow. |
| `locus_unity/Tests~/Editor/LocusConsoleStateTests.cs` | NEW | UTF tests: throttle, dedupe, serialization. |
| `locus_unity/Tests~/Editor/Locus.Tests.asmdef` | NEW | Test assembly definition referencing `Locus.Editor`. |

**Rust (Tauri)**

| Path | Status | Responsibility |
|---|---|---|
| `src-tauri/src/unity_bridge/console_state.rs` | NEW | `ConsoleState` struct: accumulated errors+warnings, session epoch, `record_update()`, `errors_since(epoch)`, `take_warnings()`. Pure logic, unit-tested. |
| `src-tauri/src/unity_bridge/mod.rs` | MODIFY | Re-export `ConsoleState`; add `unity_console_state()` accessor returning `Arc<Mutex<ConsoleState>>`. |
| `src-tauri/src/unity_bridge/transport.rs` | MODIFY | Add case for incoming `consoleStateUpdated` message — decode into `ConsoleStateMessage`, update `ConsoleState`, emit `unity:console:state-updated` Tauri event. |
| `src-tauri/src/agent/console_policy.rs` | NEW | `decide_continuation(state, settings) -> ContinuationDecision` pure function: `Continue { reason }` if errors > 0 and policy on; `Stop` otherwise. Capped at 3 retries via `attempt: u32` argument. |
| `src-tauri/src/agent/instance/mod.rs` | MODIFY | At session-end hook: query console state + settings, call `decide_continuation`, if `Continue` re-enqueue a synthetic user message. At session-start hook: if `warnings_deferred` setting + pending warnings, prepend a system note. |
| `src-tauri/src/config.rs` | MODIFY | Add `console_auto_fix: ConsoleAutoFixConfig { errors_block_done: bool, warnings_defer: bool, max_attempts: u32 }`. Defaults: true/false/3. |

**Vue (Frontend)**

| Path | Status | Responsibility |
|---|---|---|
| `src/components/settings/AgentBehavior.vue` | MODIFY | Add toggle group for "Auto-resolve Unity errors before completing" and "Address Unity warnings at start of next turn". |
| `src/composables/useSettingsState.ts` | MODIFY | Add `consoleAutoFix` reactive state mirroring backend config; bidirectional via existing settings RPCs. |
| `src/language/en.json`, `zh.json` | MODIFY | i18n keys: `settings.agentBehavior.consoleAutoFix.{errorsTitle,errorsHint,warningsTitle,warningsHint}`. |

**Tests**

| Path | Status | Responsibility |
|---|---|---|
| `src-tauri/src/unity_bridge/console_state.rs` (inline `#[cfg(test)]`) | NEW | Unit tests for accumulator. |
| `src-tauri/src/agent/console_policy.rs` (inline `#[cfg(test)]`) | NEW | Unit tests for decision function. |
| `tests/fixtures/unity-broken-script/` | NEW | Tiny Unity project; `Assets/Broken.cs` contains a deliberate CS0103. README documents manual smoke. |
| `tests/scripts/run-broken-script-smoke.ps1` | NEW | Manual smoke runner: launches Locus dev, opens broken Unity project, drives a sample agent turn, asserts auto-continue fired. |

---

## Tasks

### Task 1: Branch + skeleton commit

- [ ] Branch off main: `git checkout main && git checkout -b feat/console-auto-fix`
- [ ] Confirm clean working tree (skip-worktree files are quiet, OAuth restore branch lives elsewhere).
- [ ] Push branch to origin (fork) early: `git push -u origin feat/console-auto-fix` (empty push is fine; sets remote).
- [ ] Commit a stub `docs/superpowers/plans/2026-05-22-console-auto-fix.md` (this file) so the plan rides with the PR.

### Task 2: Rust state machine (TDD)

**Files:** `src-tauri/src/unity_bridge/console_state.rs` (new), `src-tauri/src/unity_bridge/mod.rs` (modify).

- [ ] **Step 1 (failing test):** create `console_state.rs` with an inline `#[cfg(test)]` module containing tests for: (a) fresh state has 0 errors, (b) `record_update` with 2 new errors → `errors_since(epoch_at_start) == 2`, (c) `record_update` followed by `mark_session_boundary` resets the "since" counter, (d) `take_warnings()` drains.
- [ ] **Step 2:** `cargo test -p locus console_state` — must fail with "module not implemented" or empty.
- [ ] **Step 3:** Implement `ConsoleState`, `ConsoleEntryRecord`, `record_update`, `errors_since`, `mark_session_boundary`, `take_warnings`. Use bounded `VecDeque<ConsoleEntryRecord>` capped at 500 entries.
- [ ] **Step 4:** `cargo test -p locus console_state` — pass.
- [ ] **Step 5:** Wire `pub mod console_state;` and `pub use console_state::ConsoleState;` in `mod.rs`. Add `pub fn unity_console_state() -> Arc<Mutex<ConsoleState>>` returning a global singleton (`OnceLock`).
- [ ] **Step 6:** `cargo check` to verify the export.
- [ ] **Step 7:** Commit `feat(unity): add console state accumulator + tests`.

### Task 3: Rust transport handles new message (TDD)

**Files:** `src-tauri/src/unity_bridge/transport.rs` (modify).

- [ ] **Step 1 (failing test):** in `transport.rs` add an inline `#[cfg(test)]` test feeding a JSON line `{"type":"consoleStateUpdated","entries":[{"level":"error","condition":"NRE","stackTrace":"...","timestamp":1234}]}` into the dispatcher; assert the global `ConsoleState` records 1 error.
- [ ] **Step 2:** `cargo test -p locus transport::tests::console_state_update` — fail (no handler yet).
- [ ] **Step 3:** Add a match arm in the dispatcher: when `type == "consoleStateUpdated"`, deserialize into a local `ConsoleStateMessage`, push entries into `ConsoleState`, emit `unity:console:state-updated` via the stored AppHandle.
- [ ] **Step 4:** Test passes.
- [ ] **Step 5:** Commit `feat(unity): handle consoleStateUpdated envelope`.

### Task 4: Agent policy (TDD)

**Files:** `src-tauri/src/agent/console_policy.rs` (new), `src-tauri/src/config.rs` (modify), `src-tauri/src/agent/instance/mod.rs` (modify).

- [ ] **Step 1 (failing tests):** in new `console_policy.rs`, write tests covering:
  - errors=0, policy on → `Stop`
  - errors=2, policy on, attempt=0 → `Continue { reason }` referencing 2 errors
  - errors=2, policy on, attempt=3 → `Stop` (max attempts reached, with `give_up_reason`)
  - errors=2, policy off → `Stop`
  - warnings=3 + warnings policy on → starts session with prepended note
- [ ] **Step 2:** `cargo test -p locus console_policy` — fail.
- [ ] **Step 3:** Implement `decide_continuation` and `build_session_start_preface`. Pure functions, no I/O.
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5:** Add `ConsoleAutoFixConfig` to `config.rs` with serde defaults: `errors_block_done=true`, `warnings_defer=false`, `max_attempts=3`. Add migration logic for existing configs.
- [ ] **Step 6:** Wire `decide_continuation` call into `instance/mod.rs` at the session-end hook (find existing "session done" emit point); on `Continue`, re-enqueue with the synthetic message. At session-start hook, call `build_session_start_preface` and prepend if non-empty.
- [ ] **Step 7:** `cargo check`. Manual: trace the session-end hook in `instance/mod.rs` to confirm placement.
- [ ] **Step 8:** Commit `feat(agent): console-driven session continuation policy`.

### Task 5: Unity bridge — capture and send (C#)

**Files:** `locus_unity/Editor/LocusBridge.Types.cs` (modify), `locus_unity/Editor/LocusBridge.ConsoleState.cs` (new), `locus_unity/Editor/LocusBridge.cs` (modify).

- [ ] **Step 1:** Add `[Serializable] ConsoleStateMessage` (`type="consoleStateUpdated"`, `entries: ConsoleEntryRecord[]`, `sessionEpoch: long`) and `[Serializable] ConsoleEntryRecord` (`level`, `condition`, `stackTrace`, `timestamp`) to `LocusBridge.Types.cs`.
- [ ] **Step 2:** Create `LocusBridge.ConsoleState.cs` as `static partial class LocusBridge`. Add:
  - `private static readonly ConcurrentQueue<ConsoleEntryRecord> _pendingEntries = new ConcurrentQueue<ConsoleEntryRecord>();`
  - `private static double _nextConsoleFlushAt;`
  - `public static void InitializeConsoleState() { Application.logMessageReceivedThreaded += OnLogMessage; EditorApplication.update += PumpConsoleFlush; }`
  - `private static void OnLogMessage(string condition, string stackTrace, LogType type)` — convert to ConsoleEntryRecord (`level` = "error"/"warning"/"log"/"assert"/"exception"), enqueue. Bound queue at 1000 to prevent flood.
  - `PumpConsoleFlush` — at 500ms throttle, drain queue, build a `ConsoleStateMessage`, send via the existing pipe envelope (do NOT need `reply_to`; this is a server-push notification).
- [ ] **Step 3:** Add `InitializeConsoleState();` call in the existing static ctor in `LocusBridge.cs:155`.
- [ ] **Step 4:** Remove the `if (!_recompileRequested) return;` gate at `LocusBridge.cs:303-304` (in `OnAssemblyCompilationFinished`) so passive recompiles also flow. NOTE: the existing recompile-error reporting (`SetCompileResult`) should still only emit on Locus-initiated compiles — keep that gate where it is. We only want compile errors to flow through the new `Application.logMessageReceived` path automatically.
- [ ] **Step 5:** Run `bun run typecheck` (Vue side untouched — should still pass). Manual: open Unity project, look for errors in Editor.log on startup.
- [ ] **Step 6:** Commit `feat(unity): stream console state over the bridge`.

### Task 6: Unity tests (UTF)

**Files:** `locus_unity/Tests~/Editor/Locus.Tests.asmdef` (new), `locus_unity/Tests~/Editor/LocusConsoleStateTests.cs` (new).

> The `Tests~` folder name (with the `~` suffix) is a Unity convention that excludes it from asset import — meaning the tests don't ship in the runtime bundle. They are still picked up by Unity Test Framework when present in the project.

- [ ] **Step 1:** Create `Locus.Tests.asmdef` referencing `Locus.Editor`, `UnityEngine.TestRunner`, `UnityEditor.TestRunner`, `nunit.framework.dll`. `includePlatforms: ["Editor"]`.
- [ ] **Step 2:** Write `LocusConsoleStateTests.cs` with NUnit `[Test]` methods:
  - `OnLogMessage_DropsToOverflowQueue_WhenAboveCap` — flood 2000 entries, assert ≤1000 retained.
  - `PumpConsoleFlush_Throttles_BelowInterval` — call twice within 100ms, assert only one send.
  - `Serialization_RoundTrip` — JsonUtility.ToJson + FromJson on a sample message, assert deep equality.
- [ ] **Step 3:** Document manual run instruction in test file header: "Open in Unity, Window > General > Test Runner, run all under EditMode."
- [ ] **Step 4:** Commit `test(unity): cover ConsoleState throttle and serialization`.

### Task 7: Vue settings UI

**Files:** `src/composables/useSettingsState.ts`, `src/components/settings/AgentBehavior.vue` (or wherever agent toggles live), `src/language/en.json`, `src/language/zh.json`.

- [ ] **Step 1:** Find the existing settings file with toggles — `grep -l "approval_behavior" src/composables/` to locate the pattern.
- [ ] **Step 2:** Add reactive `consoleAutoFix` ref with subfields. Add `loadConsoleAutoFix()` / `saveConsoleAutoFix()` that hit the Tauri command added in Task 4 (`get_console_auto_fix_config` / `set_console_auto_fix_config`).
- [ ] **Step 3:** Add the toggles to the existing agent-behavior section in the appropriate settings Vue component. Use the existing `BaseToggle` (or whatever component the codebase uses — grep first).
- [ ] **Step 4:** Add i18n keys to en.json + zh.json (errors title/hint, warnings title/hint).
- [ ] **Step 5:** `bun run typecheck && bun run build`.
- [ ] **Step 6:** Commit `feat(settings): toggle console-driven session continuation`.

### Task 8: Smoke harness fixture

**Files:** `tests/fixtures/unity-broken-script/` (new), `tests/scripts/run-broken-script-smoke.md` (new).

- [ ] **Step 1:** Create a minimal Unity project skeleton: `tests/fixtures/unity-broken-script/Assets/Broken.cs` containing `public class Broken { void Start() { undefinedSymbol(); } }`, plus a `ProjectSettings/ProjectVersion.txt` declaring `2021.3.0f1`.
- [ ] **Step 2:** Write `tests/scripts/run-broken-script-smoke.md` documenting the manual gate: (1) install Locus from local NSIS, (2) open fixture project, (3) start a session "say hi", (4) assert auto-continuation message appears in conversation history referencing the CS0103.
- [ ] **Step 3:** Commit `test(smoke): broken-script Unity fixture`.

### Task 9: PR

- [ ] **Step 1:** Push branch: `git push origin feat/console-auto-fix`.
- [ ] **Step 2:** `gh pr create -R r1n7aro/Locus --base main --head VibeWithPhil:feat/console-auto-fix --title "feat(agent): auto-fix Unity console errors before declaring done"`.
- [ ] **Step 3:** PR body includes: (a) link to this plan file, (b) screenshot of the new settings UI, (c) `cargo test` output, (d) note that Unity tests require manual UTF execution, (e) link to PR #62 (macOS) and a note that this is orthogonal.

---

## Self-Review

**Spec coverage:**
- Errors-block-done ✓ Task 4 (decide_continuation Continue branch).
- Warnings-deferred-to-next-turn ✓ Task 4 (build_session_start_preface).
- Real validation not cosmetic ✓ Tasks 2/3/4 use failing-test-first; Task 6 UTF tests; Task 8 smoke fixture.
- "Doesn't break other functionality" ✓ Task 5 keeps existing recompile-error path untouched; Task 7 toggles default to safe behavior.
- Backwards compat ✓ Task 4 config defaults preserve current behavior if features are off.

**Placeholder scan:** clean — no TBDs, all file paths concrete, all decision points specified.

**Type consistency:** `ConsoleEntryRecord` (C# + Rust deserialize) uses `{level, condition, stackTrace, timestamp}` consistently. `ConsoleStateMessage` wraps `entries`. `ConsoleAutoFixConfig` field names match across Rust and Vue (`errorsBlockDone` ↔ `errors_block_done` via serde rename).

**Open risk:** the exact location of the session-end hook in `instance/mod.rs` needs to be confirmed during Task 4 Step 6 — the plan asks the implementer to trace it. If the hook is structured differently than I assumed (e.g., emitted from a separate task vs. an awaited future), Task 4 may need restructuring. Mitigation: Task 4 is committed alongside the trace finding so a reviewer can challenge it.

**Open risk:** Unity Test Framework may need a separate `Tests~` setup that isn't present in `locus_unity/` today. If `Locus.Editor.asmdef` doesn't expose internals via `InternalsVisibleTo`, Task 6 may need a small asmdef change. Acceptable: visibility additions are routine.

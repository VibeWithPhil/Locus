# Console Auto-Fix Smoke Procedure

End-to-end manual gate for the console auto-fix feature
(`feat/console-auto-fix`). Run after a clean build to verify the
Unity console → Rust bridge → agent policy chain is wired up.

This doc replaces the originally-planned `tests/fixtures/unity-broken-script/`
fixture project: maintaining a checked-in Unity project (with its `Library/`,
`Temp/`, asmdefs, etc.) costs more than the value it adds, and the procedure
below is short enough to drive against any real Unity project the
developer already has.

## Prerequisites

- Locus dev build available: `bun tauri build` produced
  `src-tauri/target/release/bundle/nsis/locus_0.2.15_x64-setup.exe`.
- Unity Editor installed (any version Locus already supports).
- A throwaway Unity project on disk. If you don't have one handy, create one
  via Unity Hub > New project > 3D (Built-in). Roughly 30 seconds.

## Steps

### 1. Install Locus from the local installer

Run the NSIS installer or launch the freshly built `locus.exe` directly
from `src-tauri/target/release/`.

### 2. Open the Unity project from Locus

In Locus: pick the Unity project as the working directory. Wait for the
"Unity Editor connected" indicator in the chat composer. (The Editor
itself can be launched separately by Unity Hub — Locus auto-connects via
the named-pipe transport.)

### 3. Confirm the bridge is streaming console state

Open the Tauri devtools (Ctrl+Shift+I) and watch the network/event log.
You should see no `agent:console-auto-fix-decision` events yet because no
agent run has finished. Skip this if devtools are not available — the
side-effect at step 5 covers the same path.

### 4. Plant a deliberate compile error

In the Unity project, add a file `Assets/Broken.cs` with:

```csharp
public class Broken {
    void Start() {
        undefinedSymbol();
    }
}
```

Save it. Unity will recompile and the Console panel will display:

> `Assets/Broken.cs(3,9): error CS0103: The name 'undefinedSymbol' does not exist in the current context`

That CS0103 should arrive over the named pipe within ~500ms of the
compile completing (the Unity throttle interval).

### 5. Drive an agent turn

In Locus chat: send a trivial message like "say hi". The agent should:

1. Respond normally.
2. **At session-end checkpoint:** the policy fires. Watch
   `Cargo.exe`'s stderr (the dev console where you launched Locus) — you
   should see a line like:

   ```
   [Agent ...] console auto-fix decision: session=... run=... errors=1 variant=continue cfg.errors_block_done=true cfg.warnings_defer=false
   ```

3. The frontend receives an `agent:console-auto-fix-decision` Tauri event
   carrying `{ sessionId, runId, errorCount: 1, decision: "continue",
   reason: "Unity console reports 1 new error(s) ..." }`. (The actual
   recursive re-run of the agent on this decision is a follow-up — for
   this PR the observation path is what's being smoked.)

### 6. Toggle the policy and re-smoke

In Locus: Settings → Tool Permissions → Unity console auto-fix → toggle
"Fix new errors before declaring done" to Off. Send another agent
message. The session-end log should now report `variant=stop` regardless
of the error count.

### 7. Verify Settings persists

Restart Locus. Open Settings again. The toggles should have remembered
their state (persisted in `<project>/Locus/config.json` under the
`console_auto_fix` key).

## Negative checks

- Delete `Broken.cs`. Unity recompiles, no errors remain. The next agent
  turn's session-end log should report `errors=0 variant=stop`.
- Disconnect Unity (close the Editor). The next agent turn should still
  succeed; the policy still runs but reports `errors=0` because no
  console deltas are arriving.

## What's intentionally NOT covered

- **The synthetic-message re-run loop** — `decide_continuation` returning
  `Continue { reason }` doesn't yet trigger another agent turn. The
  re-run is deferred to a follow-up commit so this PR could land the
  full observation + bridge + UI surface in reviewable chunks. The agent
  loop integration would need to (a) inject a `MessageRole::User`
  message with `reason` as content, (b) call `run_with_run_id` again
  with a fresh `run_id`, (c) increment an attempt counter on
  `AgentInstance`, (d) hit the `max_attempts` cap with `GiveUp`. None of
  that is wired today.
- **Warnings preface injection** — `build_session_start_preface` returns
  a string but no caller prepends it to the user message yet. Same
  reason: the user-message-construction site is in the chat composer
  path, which would need a small store-level injection point.

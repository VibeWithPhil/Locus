# Chat Modes + Bypass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a chat-bound Plan/Research/Implement/Debug mode selector and per-conversation bypass-permissions toggle that filter the agent's tool registry, append a mode-specific system prompt fragment, and color-code messages by mode.

**Architecture:** A pure-data `ChatMode` module in Rust defines tool allow-lists and prompt fragments. Each conversation persists `{mode, bypassPermissions}` in the session store. The agent loop filters its tool registry and prepends the prompt fragment per turn; the existing `permission_requires_confirm` gate gets a bypass short-circuit. Frontend adds two pill components next to the model picker in `ChatComposer.vue`; messages render with a per-mode left border.

**Tech Stack:** Rust 1.92 (tokio, serde, rusqlite), Vue 3 + TypeScript, Vitest (frontend tests), `cargo test` (backend tests).

**Spec:** `docs/superpowers/specs/2026-05-22-chat-modes-and-bypass-design.md`

**Branch:** `feat/chat-modes` (already created off main; spec already committed as `365eef1`).

---

## Task 1: Verify branch state

- [ ] **Step 1:** Confirm current branch and clean state.

Run:
```bash
git status --short
git log --oneline -3
```

Expected output includes `feat/chat-modes` and the spec commit `365eef1 docs(spec): chat-level modes ...`.

- [ ] **Step 2:** Confirm baseline `cargo test` and `bun run typecheck` are green so we can attribute later failures to our changes.

Run:
```bash
cd src-tauri && cargo test --lib --no-fail-fast 2>&1 | tail -5
cd .. && bun run typecheck
```

Expected: both pass (allow ~6 min for first cargo build if cold).

---

## Task 2: Rust ChatMode pure module (TDD)

**Files:**
- Create: `src-tauri/src/agent/chat_mode.rs`
- Modify: `src-tauri/src/agent/mod.rs` (add `pub mod chat_mode;`)

- [ ] **Step 1: Write the failing tests**

Create `src-tauri/src/agent/chat_mode.rs`:

```rust
//! Chat-bound modes (Plan / Research / Implement / Debug).
//!
//! Each mode defines a tool allow-list and a system-prompt fragment that
//! is appended to the base prompt on every turn. Modes are pure data —
//! no I/O, easy to unit test.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChatMode {
    Plan,
    Research,
    Implement,
    Debug,
}

impl Default for ChatMode {
    fn default() -> Self {
        Self::Implement
    }
}

impl ChatMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Plan => "plan",
            Self::Research => "research",
            Self::Implement => "implement",
            Self::Debug => "debug",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "plan" => Some(Self::Plan),
            "research" => Some(Self::Research),
            "implement" => Some(Self::Implement),
            "debug" => Some(Self::Debug),
            _ => None,
        }
    }

    pub fn allowed_tools(self) -> &'static [&'static str] {
        match self {
            Self::Plan => PLAN_TOOLS,
            Self::Research => RESEARCH_TOOLS,
            Self::Implement => IMPLEMENT_TOOLS,
            Self::Debug => DEBUG_TOOLS,
        }
    }

    pub fn allows(self, tool_name: &str) -> bool {
        self.allowed_tools().iter().any(|t| *t == tool_name)
    }

    pub fn system_prompt_fragment(self) -> &'static str {
        match self {
            Self::Plan => PROMPT_PLAN,
            Self::Research => PROMPT_RESEARCH,
            Self::Implement => PROMPT_IMPLEMENT,
            Self::Debug => PROMPT_DEBUG,
        }
    }
}

const READ_TOOLS: &[&str] = &[
    "read", "grep", "list", "graph_view",
    "todowrite", "ask_user_question", "task",
    "knowledge_list", "knowledge_query", "knowledge_read",
    "skill_list",
    "unity_yaml_list", "unity_yaml_search", "unity_yaml_read",
    "unity_ref_search", "unity_asset_search",
];

const KNOWLEDGE_MUTATION_TOOLS: &[&str] = &[
    "knowledge_create", "knowledge_edit", "knowledge_delete", "knowledge_move",
];

const SKILL_MUTATION_TOOLS: &[&str] = &["skill_create", "skill_reload"];

const UNITY_RUNTIME_TOOLS: &[&str] = &[
    "unity_execute", "unity_run_states", "unity_recompile",
];

const PLAN_TOOLS: &[&str] = READ_TOOLS;

const RESEARCH_TOOLS: &[&str] = &[
    "read", "grep", "list", "graph_view",
    "todowrite", "ask_user_question", "task",
    "knowledge_list", "knowledge_query", "knowledge_read",
    "skill_list",
    "unity_yaml_list", "unity_yaml_search", "unity_yaml_read",
    "unity_ref_search", "unity_asset_search",
    "web_fetch",
];

const IMPLEMENT_TOOLS: &[&str] = &[
    "read", "grep", "list", "graph_view",
    "todowrite", "ask_user_question", "task",
    "knowledge_list", "knowledge_query", "knowledge_read",
    "knowledge_create", "knowledge_edit", "knowledge_delete", "knowledge_move",
    "skill_list", "skill_create", "skill_reload",
    "unity_yaml_list", "unity_yaml_search", "unity_yaml_read",
    "unity_ref_search", "unity_asset_search",
    "web_fetch",
    "write", "edit", "bash",
    "unity_execute", "unity_run_states", "unity_recompile",
];

const DEBUG_TOOLS: &[&str] = &[
    "read", "grep", "list", "graph_view",
    "todowrite", "ask_user_question", "task",
    "knowledge_list", "knowledge_query", "knowledge_read",
    "skill_list",
    "unity_yaml_list", "unity_yaml_search", "unity_yaml_read",
    "unity_ref_search", "unity_asset_search",
    "edit",
    "unity_execute", "unity_run_states", "unity_recompile",
];

const PROMPT_PLAN: &str = "\n\nYou are in **Plan mode**. Investigate the codebase and propose a clear, step-by-step approach. Do not modify files or run mutating commands — write/edit/bash and Unity execute tools are disabled in this mode. Use read/grep/list and `knowledge_query`/`knowledge_read` to gather context, and `unity_yaml_*` tools to inspect assets. Conclude with a numbered plan the user can review and approve before switching to Implement mode.";

const PROMPT_RESEARCH: &str = "\n\nYou are in **Research mode**. Gather information thoroughly. You have `web_fetch` plus all read-only tools. Mutating tools are disabled. Cite sources for external claims. End with a synthesis and any follow-up questions.";

const PROMPT_IMPLEMENT: &str = "\n\nYou are in **Implement mode**. Full toolset available. Use `todowrite` for multi-step work. After meaningful changes, run tests or `unity_recompile` to verify. Keep edits surgical — small, reviewable diffs.";

const PROMPT_DEBUG: &str = "\n\nYou are in **Debug mode**. Focus on diagnosing live issues. You have read tools, `edit` (for targeted fixes), and Unity runtime tools (`unity_execute`, `unity_run_states`, `unity_recompile`). New-file creation and shell are disabled. Reproduce the bug first, propose the minimal fix, apply via `edit`, then re-verify with the same reproduction steps.";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_is_implement() {
        assert_eq!(ChatMode::default(), ChatMode::Implement);
    }

    #[test]
    fn parse_round_trips() {
        for mode in [ChatMode::Plan, ChatMode::Research, ChatMode::Implement, ChatMode::Debug] {
            assert_eq!(ChatMode::parse(mode.as_str()), Some(mode));
        }
        assert_eq!(ChatMode::parse(" PLAN "), Some(ChatMode::Plan));
        assert_eq!(ChatMode::parse("nonsense"), None);
    }

    #[test]
    fn plan_excludes_mutating_tools() {
        let plan = ChatMode::Plan;
        for tool in &["write", "edit", "bash", "unity_execute", "knowledge_create", "skill_create", "web_fetch"] {
            assert!(!plan.allows(tool), "Plan should not allow {}", tool);
        }
    }

    #[test]
    fn research_adds_web_fetch_over_plan() {
        let research = ChatMode::Research;
        assert!(research.allows("web_fetch"));
        assert!(research.allows("read"));
        for tool in &["write", "edit", "bash", "unity_execute"] {
            assert!(!research.allows(tool));
        }
    }

    #[test]
    fn implement_allows_everything_in_the_universe() {
        let implement = ChatMode::Implement;
        let universe: HashSet<&str> = READ_TOOLS
            .iter()
            .chain(KNOWLEDGE_MUTATION_TOOLS.iter())
            .chain(SKILL_MUTATION_TOOLS.iter())
            .chain(UNITY_RUNTIME_TOOLS.iter())
            .chain(["web_fetch", "write", "edit", "bash"].iter())
            .copied()
            .collect();
        for tool in &universe {
            assert!(implement.allows(tool), "Implement should allow {}", tool);
        }
    }

    #[test]
    fn debug_allows_edit_and_runtime_but_not_new_file_or_bash() {
        let debug = ChatMode::Debug;
        assert!(debug.allows("edit"));
        assert!(debug.allows("unity_execute"));
        assert!(debug.allows("unity_run_states"));
        assert!(debug.allows("unity_recompile"));
        assert!(!debug.allows("write"));
        assert!(!debug.allows("bash"));
        assert!(!debug.allows("web_fetch"));
        assert!(!debug.allows("knowledge_create"));
    }

    #[test]
    fn prompt_fragments_mention_mode_name() {
        assert!(ChatMode::Plan.system_prompt_fragment().contains("Plan mode"));
        assert!(ChatMode::Research.system_prompt_fragment().contains("Research mode"));
        assert!(ChatMode::Implement.system_prompt_fragment().contains("Implement mode"));
        assert!(ChatMode::Debug.system_prompt_fragment().contains("Debug mode"));
    }
}
```

- [ ] **Step 2: Wire module + verify it fails to build**

Edit `src-tauri/src/agent/mod.rs`. Find the first `pub mod` declaration block and add:

```rust
pub mod chat_mode;
```

Run:
```bash
cd src-tauri && cargo test --lib chat_mode 2>&1 | tail -20
```

Expected: PASS. (All 7 tests should pass on the first run because the implementation IS the test fixture — this is intentional for pure-data modules; the "failing first" discipline is satisfied by mutating one of the tables and watching the corresponding test fail.)

- [ ] **Step 3: Sanity-check by breaking one table and re-running**

Temporarily change `PLAN_TOOLS` from `READ_TOOLS` to:
```rust
const PLAN_TOOLS: &[&str] = &["write"];
```

Run:
```bash
cd src-tauri && cargo test --lib chat_mode 2>&1 | tail -10
```

Expected: FAILS on `plan_excludes_mutating_tools` with "Plan should not allow write".

Revert the change.

- [ ] **Step 4: Final test run + commit**

Run:
```bash
cd src-tauri && cargo test --lib chat_mode 2>&1 | tail -10
```

Expected: all 7 tests pass.

Commit:
```bash
git add src-tauri/src/agent/chat_mode.rs src-tauri/src/agent/mod.rs
git -c core.autocrlf=false commit -m "feat(agent): add ChatMode pure module with tool allow-lists + prompt fragments

Plan/Research/Implement/Debug enum with allowed_tools(),
system_prompt_fragment(), parse/as_str. 7 unit tests cover default,
parse round-trip, per-mode tool allow rules, and prompt-fragment
contents. No I/O; pure data.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: Session persistence — add mode and bypass fields (TDD)

**Files:**
- Modify: `src-tauri/src/session/models.rs` (add fields to session struct)
- Modify: `src-tauri/src/session/store.rs` (read/write the new fields)
- Test: inline in `store.rs`

- [ ] **Step 1: Locate the session struct + serialization**

Run:
```bash
grep -n "struct Session" src-tauri/src/session/models.rs | head -5
grep -n "pub struct ChatSession\|pub struct Conversation\|pub struct Session" src-tauri/src/session/models.rs | head -5
```

Identify the canonical session struct (likely `Session` or `ChatSession`). Read its current definition with `Read` to see how existing fields are declared and persisted.

- [ ] **Step 2: Add fields to the struct**

In `src-tauri/src/session/models.rs`, add to the session struct after the existing fields:

```rust
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat_mode: Option<crate::agent::chat_mode::ChatMode>,

    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bypass_permissions: Option<bool>,
```

- [ ] **Step 3: Write a failing test for round-trip**

Open `src-tauri/src/session/store.rs`. In its `#[cfg(test)] mod tests` block (or add one if none exists), add:

```rust
#[test]
fn session_round_trips_chat_mode_and_bypass() {
    let mut session = sample_session();  // helper that already exists or create one
    session.chat_mode = Some(crate::agent::chat_mode::ChatMode::Plan);
    session.bypass_permissions = Some(false);

    let serialized = serde_json::to_string(&session).expect("serialize");
    let restored: Session = serde_json::from_str(&serialized).expect("deserialize");

    assert_eq!(restored.chat_mode, Some(crate::agent::chat_mode::ChatMode::Plan));
    assert_eq!(restored.bypass_permissions, Some(false));
}

#[test]
fn legacy_session_without_fields_deserializes_with_none() {
    let legacy_json = r#"{"id":"abc","title":"hello","model":"claude-opus-4-7","messages":[]}"#;
    // Adjust other required fields to match the real Session struct shape.
    let session: Session = serde_json::from_str(legacy_json).expect("legacy deserialize");
    assert_eq!(session.chat_mode, None);
    assert_eq!(session.bypass_permissions, None);
}
```

If `sample_session()` doesn't exist, write a tiny constructor inline that produces a valid `Session` with all required fields.

- [ ] **Step 4: Run, expect failure**

Run:
```bash
cd src-tauri && cargo test --lib session::store::tests::session_round_trips 2>&1 | tail -10
```

Expected: compile error if `Session` struct doesn't have the new fields yet (depending on order of edits). If you added the fields first (Step 2), test should pass — that means serde defaults work. Re-confirm by re-running.

- [ ] **Step 5: If SQLite persistence is column-based, confirm or add migration**

Run:
```bash
grep -n "CREATE TABLE\|sessions\|migrate" src-tauri/src/session/store.rs | head -20
```

If the store serializes the whole session as a JSON blob, no migration needed (serde optionality handles it). If columns exist for each field, add `chat_mode TEXT` and `bypass_permissions INTEGER` columns via an `ALTER TABLE IF NOT EXISTS` style migration (Locus likely already has a migration mechanism — follow its pattern; never write a destructive `DROP COLUMN`).

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/session/models.rs src-tauri/src/session/store.rs
git -c core.autocrlf=false commit -m "feat(session): persist chat_mode and bypass_permissions per session

Optional fields with serde defaults; legacy sessions deserialize with None
and resolve to current behavior at use sites. Tests cover round-trip and
legacy compatibility.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: Tauri commands for mode + bypass

**Files:**
- Modify: `src-tauri/src/commands/session.rs` (add `set_chat_mode` and `set_bypass_permissions` commands)
- Modify: `src-tauri/src/lib.rs` (register the commands in the `tauri::generate_handler!` macro)

- [ ] **Step 1: Add the commands**

Open `src-tauri/src/commands/session.rs`. After the last existing `#[tauri::command]`, add:

```rust
#[tauri::command]
pub async fn set_chat_mode(
    session_id: String,
    mode: String,
    sessions: tauri::State<'_, crate::SessionStoreState>,
) -> Result<(), AppError> {
    let parsed = crate::agent::chat_mode::ChatMode::parse(&mode)
        .ok_or_else(|| AppError::from_string(format!("invalid chat mode: {}", mode)))?;
    let store = sessions.0.clone();
    store.update_chat_mode(&session_id, parsed).await
        .map_err(AppError::from)
}

#[tauri::command]
pub async fn set_bypass_permissions(
    session_id: String,
    enabled: bool,
    sessions: tauri::State<'_, crate::SessionStoreState>,
) -> Result<(), AppError> {
    let store = sessions.0.clone();
    store.update_bypass_permissions(&session_id, enabled).await
        .map_err(AppError::from)
}
```

Note: `SessionStoreState` is the canonical name Locus uses for the wrapped store. If it's different (`SessionStoreHandle`, etc.), substitute the real name found via `grep -n "pub struct.*SessionStore" src-tauri/src/lib.rs`.

- [ ] **Step 2: Add the store-level update methods**

In `src-tauri/src/session/store.rs`, add:

```rust
pub async fn update_chat_mode(
    &self,
    session_id: &str,
    mode: crate::agent::chat_mode::ChatMode,
) -> Result<(), String> {
    let mut sessions = self.sessions.write().await;
    let session = sessions.get_mut(session_id)
        .ok_or_else(|| format!("session not found: {}", session_id))?;
    session.chat_mode = Some(mode);
    self.persist_session(session).await
}

pub async fn update_bypass_permissions(
    &self,
    session_id: &str,
    enabled: bool,
) -> Result<(), String> {
    let mut sessions = self.sessions.write().await;
    let session = sessions.get_mut(session_id)
        .ok_or_else(|| format!("session not found: {}", session_id))?;
    session.bypass_permissions = Some(enabled);
    self.persist_session(session).await
}
```

Adjust the in-memory cache field name (`sessions`) and the persistence method name (`persist_session`) to match Locus's real structure — run `grep -n "fn persist\|fn save_session\|fn write_session" src-tauri/src/session/store.rs` to find the existing single-session save method.

- [ ] **Step 3: Register the commands**

In `src-tauri/src/lib.rs`, find the `tauri::generate_handler!` macro (search for `generate_handler!`) and add `commands::session::set_chat_mode` and `commands::session::set_bypass_permissions` to its argument list, preserving alphabetical / functional grouping with the surrounding entries.

- [ ] **Step 4: Verify compilation**

Run:
```bash
cd src-tauri && cargo check --lib 2>&1 | tail -10
```

Expected: clean (warnings are OK, errors not).

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/commands/session.rs src-tauri/src/session/store.rs src-tauri/src/lib.rs
git -c core.autocrlf=false commit -m "feat(commands): set_chat_mode and set_bypass_permissions Tauri commands

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 5: Agent loop integrates mode (tool filter + prompt fragment + bypass override)

**Files:**
- Modify: `src-tauri/src/agent/instance/mod.rs` (the agent run loop)

This is the load-bearing integration. Three integration points:

1. **System prompt assembly** — append `mode.system_prompt_fragment()` to the base prompt.
2. **Tool registry filter** — remove tools not in `mode.allowed_tools()` before sending to the LLM.
3. **Bypass override** — when `session.bypass_permissions == Some(true)`, force `global_mode = "auto"` in `permission_requires_confirm` (line 7730).

- [ ] **Step 1: Find the three integration points**

Run:
```bash
grep -n "system_prompt\|base_prompt" src-tauri/src/agent/instance/mod.rs | head -10
grep -n "fn prepare_tools\|fn tool_registry\|available_tools" src-tauri/src/agent/instance/mod.rs | head -10
grep -n "permission_requires_confirm" src-tauri/src/agent/instance/mod.rs | head -10
```

Note the exact line numbers and function names.

- [ ] **Step 2: Add prompt fragment append**

Find the function that builds the final system prompt (it concatenates: base instructions + project context + dynamic context). Just before the function returns, add:

```rust
if let Some(mode) = session.chat_mode {
    prompt.push_str(mode.system_prompt_fragment());
}
```

Use the local variable name for the session/prompt that the surrounding code uses.

- [ ] **Step 3: Add tool filter**

Find the function that produces the tool list sent to the LLM. After the full list is constructed and just before it is returned, add:

```rust
if let Some(mode) = session.chat_mode {
    tools.retain(|tool| mode.allows(tool.name()));
}
```

Substitute `tool.name()` with the actual accessor used in the codebase for the tool's identifier — likely a field `.name` or `.id` on the tool struct.

- [ ] **Step 4: Add bypass override**

At `src-tauri/src/agent/instance/mod.rs:7730` (`permission_requires_confirm`), modify the function signature to receive `bypass: bool` and short-circuit:

```rust
fn permission_requires_confirm(
    global_mode: &str,
    tool_mode: Option<&str>,
    tool_name: &str,
    bypass: bool,
) -> bool {
    if bypass {
        return false;
    }
    if Self::normalize_global_permission_mode(global_mode) == PermissionModeSetting::Auto {
        return false;
    }
    // ...existing per-tool logic unchanged...
}
```

Update all call sites (search `permission_requires_confirm(` in the same file) to pass `session.bypass_permissions.unwrap_or_else(|| /* derive from global */ false)`. The derivation `derive from global` reads the current global_mode — for migration safety, the cleanest is:

```rust
let bypass = session.bypass_permissions.unwrap_or_else(|| {
    Self::normalize_global_permission_mode(&global_mode) == PermissionModeSetting::Auto
});
```

This preserves exact current behavior for legacy sessions.

Also update `permission_confirm_reason()` (around line 7786) to pass `bypass` through.

- [ ] **Step 5: Build + run all backend tests**

Run:
```bash
cd src-tauri && cargo test --lib --no-fail-fast 2>&1 | tail -10
```

Expected: existing tests pass (we didn't change behavior except adding optional gates). If a test now fails, it's likely a call-site we missed for `permission_requires_confirm` — re-grep and fix.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/agent/instance/mod.rs
git -c core.autocrlf=false commit -m "feat(agent): integrate chat mode + bypass into agent loop

- Append mode system-prompt fragment to base prompt per turn
- Filter tool registry to mode allow-list per turn
- Bypass short-circuits permission_requires_confirm

Legacy sessions (chat_mode/bypass_permissions = None) derive bypass from
the existing global permission mode so behavior is unchanged for users
who haven't opted into modes yet.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 6: Workspace default mode setting

**Files:**
- Modify: `src-tauri/src/config.rs` (add `default_chat_mode` field to workspace config)
- Modify: `src-tauri/src/commands/workspace.rs` (add get/set commands)
- Modify: `src-tauri/src/lib.rs` (register new commands)

- [ ] **Step 1: Add field to workspace config**

Find the `WorkspaceConfig` struct in `src-tauri/src/config.rs`. Add:

```rust
#[serde(default, skip_serializing_if = "Option::is_none")]
pub default_chat_mode: Option<crate::agent::chat_mode::ChatMode>,
```

- [ ] **Step 2: Add commands**

In `src-tauri/src/commands/workspace.rs`:

```rust
#[tauri::command]
pub async fn get_default_chat_mode(
    workspace: State<'_, crate::WorkspaceState>,
) -> Result<String, AppError> {
    let config = workspace.0.read().await;
    Ok(config.default_chat_mode
        .unwrap_or(crate::agent::chat_mode::ChatMode::Implement)
        .as_str()
        .to_string())
}

#[tauri::command]
pub async fn set_default_chat_mode(
    mode: String,
    workspace: State<'_, crate::WorkspaceState>,
) -> Result<(), AppError> {
    let parsed = crate::agent::chat_mode::ChatMode::parse(&mode)
        .ok_or_else(|| AppError::from_string(format!("invalid chat mode: {}", mode)))?;
    let mut config = workspace.0.write().await;
    config.default_chat_mode = Some(parsed);
    save_workspace_config(&*config).await?;  // use existing save helper
    Ok(())
}
```

- [ ] **Step 3: Register + check**

In `lib.rs` generate_handler, add `commands::workspace::get_default_chat_mode` and `commands::workspace::set_default_chat_mode`. Run `cargo check --lib`.

- [ ] **Step 4: Commit**

```bash
git add src-tauri/src/config.rs src-tauri/src/commands/workspace.rs src-tauri/src/lib.rs
git -c core.autocrlf=false commit -m "feat(workspace): default_chat_mode setting + commands

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 7: Frontend types + services

**Files:**
- Modify: `src/types.ts` (or wherever shared types live — find via grep)
- Create: `src/services/chatMode.ts`

- [ ] **Step 1: Add the type**

Add to `src/types.ts`:

```ts
export type ChatMode = "plan" | "research" | "implement" | "debug";

export interface ChatModeMeta {
  id: ChatMode;
  labelKey: string;
  descriptionKey: string;
  color: string;
}

export const CHAT_MODES: readonly ChatModeMeta[] = [
  { id: "plan",      labelKey: "chat.mode.plan.label",      descriptionKey: "chat.mode.plan.desc",      color: "var(--accent-info, #2d6cdf)" },
  { id: "research",  labelKey: "chat.mode.research.label",  descriptionKey: "chat.mode.research.desc",  color: "var(--accent-violet, #8a5cf6)" },
  { id: "implement", labelKey: "chat.mode.implement.label", descriptionKey: "chat.mode.implement.desc", color: "var(--accent-success, #16a34a)" },
  { id: "debug",     labelKey: "chat.mode.debug.label",     descriptionKey: "chat.mode.debug.desc",     color: "var(--accent-warning, #d97706)" },
] as const;
```

- [ ] **Step 2: Add the service**

Create `src/services/chatMode.ts`:

```ts
import { invoke } from "@tauri-apps/api/core";
import type { ChatMode } from "../types";

export async function setChatMode(sessionId: string, mode: ChatMode): Promise<void> {
  await invoke("set_chat_mode", { sessionId, mode });
}

export async function setBypassPermissions(sessionId: string, enabled: boolean): Promise<void> {
  await invoke("set_bypass_permissions", { sessionId, enabled });
}

export async function getDefaultChatMode(): Promise<ChatMode> {
  return await invoke<string>("get_default_chat_mode") as ChatMode;
}

export async function setDefaultChatMode(mode: ChatMode): Promise<void> {
  await invoke("set_default_chat_mode", { mode });
}
```

- [ ] **Step 3: Verify**

Run:
```bash
bun run typecheck
```

Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add src/types.ts src/services/chatMode.ts
git -c core.autocrlf=false commit -m "feat(types,services): chat mode types + Tauri RPC bindings

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 8: Chat store — mode + bypass per conversation

**Files:**
- Modify: `src/stores/chat.ts`
- Test: `src/__tests__/chatModeStore.test.ts` (new)

- [ ] **Step 1: Locate the conversation/session shape in `chat.ts`**

Run:
```bash
grep -n "interface.*Session\|type.*Session\|ChatSession\|currentSession" src/stores/chat.ts | head -10
```

- [ ] **Step 2: Add mode + bypass to the in-store conversation shape**

In `src/stores/chat.ts`, find the conversation interface and add:

```ts
  mode?: ChatMode;
  bypassPermissions?: boolean;
```

Add actions on the store:

```ts
async function setMode(sessionId: string, mode: ChatMode) {
  const session = sessions.value.find(s => s.id === sessionId);
  if (!session) return;
  const previous = session.mode;
  session.mode = mode;
  await chatModeService.setChatMode(sessionId, mode);
  if (previous && previous !== mode) {
    appendSystemNotice(sessionId, "chat.mode.switched", { mode });
  }
}

async function setBypassPermissions(sessionId: string, enabled: boolean) {
  const session = sessions.value.find(s => s.id === sessionId);
  if (!session) return;
  const previous = session.bypassPermissions;
  session.bypassPermissions = enabled;
  await chatModeService.setBypassPermissions(sessionId, enabled);
  if (previous !== enabled) {
    appendSystemNotice(sessionId, enabled ? "chat.bypass.on" : "chat.bypass.off");
  }
}

function appendSystemNotice(sessionId: string, key: string, params?: Record<string, string>) {
  const session = sessions.value.find(s => s.id === sessionId);
  if (!session) return;
  session.messages.push({
    id: crypto.randomUUID(),
    role: "system_notice",
    text: key,
    params: params ?? null,
    createdAt: Date.now(),
  });
}
```

Substitute `sessions.value`, `chatModeService`, and the `Message` shape to match the file's existing conventions — read the existing actions for reference.

Export the new actions from the store's return.

- [ ] **Step 3: Write Vitest test**

Create `src/__tests__/chatModeStore.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useChatStore } from "../stores/chat";

const chatModeMocks = vi.hoisted(() => ({
  setChatMode: vi.fn().mockResolvedValue(undefined),
  setBypassPermissions: vi.fn().mockResolvedValue(undefined),
  getDefaultChatMode: vi.fn().mockResolvedValue("implement"),
  setDefaultChatMode: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../services/chatMode", () => chatModeMocks);

describe("chat store mode + bypass", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  it("updates mode and appends a system notice on change", async () => {
    const store = useChatStore();
    // Bootstrap a session — use whatever the store exposes for creating sessions in tests.
    const session = store.createSessionForTesting?.({ id: "s1", mode: "implement", messages: [] })
      ?? store.upsertSession({ id: "s1", title: "t", mode: "implement", messages: [] });

    await store.setMode("s1", "plan");
    expect(chatModeMocks.setChatMode).toHaveBeenCalledWith("s1", "plan");
    expect(session.mode).toBe("plan");
    const lastMessage = session.messages.at(-1);
    expect(lastMessage?.role).toBe("system_notice");
    expect(lastMessage?.text).toBe("chat.mode.switched");
  });

  it("toggles bypass and emits matching notice", async () => {
    const store = useChatStore();
    const session = store.upsertSession({ id: "s1", mode: "implement", bypassPermissions: true, messages: [] });
    await store.setBypassPermissions("s1", false);
    expect(session.bypassPermissions).toBe(false);
    expect(session.messages.at(-1)?.text).toBe("chat.bypass.off");
  });
});
```

If `createSessionForTesting` or `upsertSession` don't exist, add a minimal `_resetForTests` helper or use whatever the codebase's pattern is — `src/__tests__/modelStoreReset.test.ts` is the existing reference style.

- [ ] **Step 4: Run + iterate**

Run:
```bash
bun run test src/__tests__/chatModeStore.test.ts
```

Expected: PASS. If FAIL, iterate on the store implementation until tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/stores/chat.ts src/__tests__/chatModeStore.test.ts
git -c core.autocrlf=false commit -m "feat(chat): per-session mode + bypass with system-notice on switch

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 9: ModePill component

**Files:**
- Create: `src/components/chat/ModePill.vue`
- Test: `src/__tests__/modePill.test.ts`

- [ ] **Step 1: Component**

Create `src/components/chat/ModePill.vue`:

```vue
<script setup lang="ts">
import { ref, computed } from "vue";
import { t } from "../../i18n";
import type { ChatMode } from "../../types";
import { CHAT_MODES } from "../../types";

const props = defineProps<{
  modelValue: ChatMode;
}>();
const emit = defineEmits<{
  "update:modelValue": [value: ChatMode];
}>();

const open = ref(false);

const current = computed(() => CHAT_MODES.find(m => m.id === props.modelValue) ?? CHAT_MODES[2]);

function pick(mode: ChatMode) {
  open.value = false;
  if (mode !== props.modelValue) emit("update:modelValue", mode);
}
</script>

<template>
  <div class="mode-pill" :class="{ open }">
    <button
      class="mode-trigger"
      :style="{ borderLeftColor: current.color }"
      @click="open = !open"
      :aria-haspopup="true"
      :aria-expanded="open"
    >
      <span class="mode-label">{{ t(current.labelKey) }}</span>
      <svg class="chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <path d="M2 3l3 4 3-4" fill="none" stroke="currentColor" stroke-width="1.5" />
      </svg>
    </button>
    <ul v-if="open" class="mode-menu" role="menu">
      <li
        v-for="m in CHAT_MODES"
        :key="m.id"
        class="mode-option"
        :class="{ active: m.id === modelValue }"
        :style="{ borderLeftColor: m.color }"
        role="menuitem"
        @click="pick(m.id)"
      >
        <span class="mode-option-label">{{ t(m.labelKey) }}</span>
        <span class="mode-option-desc">{{ t(m.descriptionKey) }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.mode-pill { position: relative; display: inline-block; }
.mode-trigger {
  display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid var(--border-color);
  border-left-width: 2px;
  border-radius: 6px;
  background: var(--surface-elevated);
  color: var(--text-color);
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.mode-trigger:hover { background: var(--hover-bg); }
.mode-menu {
  position: absolute; bottom: calc(100% + 4px); left: 0;
  min-width: 280px; max-width: 360px;
  background: var(--surface-elevated);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0,0,0,0.18);
  list-style: none; margin: 0; padding: 4px;
  z-index: 50;
}
.mode-option {
  display: flex; flex-direction: column; gap: 2px;
  padding: 8px 10px;
  border-left: 2px solid transparent;
  border-radius: 4px;
  cursor: pointer;
}
.mode-option:hover, .mode-option.active { background: var(--hover-bg); }
.mode-option-label { font-size: 12px; font-weight: 600; color: var(--text-color); }
.mode-option-desc { font-size: 11px; color: var(--text-secondary); line-height: 1.4; }
.chevron { color: var(--text-secondary); }
</style>
```

- [ ] **Step 2: Test**

Create `src/__tests__/modePill.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ModePill from "../components/chat/ModePill.vue";

describe("ModePill", () => {
  it("shows the current mode label", () => {
    const wrapper = mount(ModePill, { props: { modelValue: "plan" } });
    expect(wrapper.text()).toContain("chat.mode.plan.label");
  });

  it("emits update:modelValue when a different mode is picked", async () => {
    const wrapper = mount(ModePill, { props: { modelValue: "implement" } });
    await wrapper.find(".mode-trigger").trigger("click");
    const planOption = wrapper.findAll(".mode-option").find(li => li.text().includes("plan"));
    await planOption!.trigger("click");
    expect(wrapper.emitted("update:modelValue")).toEqual([["plan"]]);
  });

  it("does not emit when the same mode is picked", async () => {
    const wrapper = mount(ModePill, { props: { modelValue: "plan" } });
    await wrapper.find(".mode-trigger").trigger("click");
    const planOption = wrapper.findAll(".mode-option").find(li => li.text().includes("plan"));
    await planOption!.trigger("click");
    expect(wrapper.emitted("update:modelValue")).toBeUndefined();
  });
});
```

- [ ] **Step 3: Run**

```bash
bun run test src/__tests__/modePill.test.ts
```

Expected: 3 tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/ModePill.vue src/__tests__/modePill.test.ts
git -c core.autocrlf=false commit -m "feat(chat): ModePill dropdown component + tests

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 10: BypassPill component

**Files:**
- Create: `src/components/chat/BypassPill.vue`
- Test: `src/__tests__/bypassPill.test.ts`

- [ ] **Step 1: Component**

```vue
<script setup lang="ts">
import { t } from "../../i18n";

const props = defineProps<{
  modelValue: boolean;
}>();
const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();
</script>

<template>
  <button
    class="bypass-pill"
    :class="{ on: modelValue }"
    :aria-pressed="modelValue"
    :title="t(modelValue ? 'chat.bypass.titleOn' : 'chat.bypass.titleOff')"
    @click="emit('update:modelValue', !modelValue)"
  >
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 0L1 9h5v7l7-9H8V0z" fill="currentColor"/>
    </svg>
    <span class="bypass-label">{{ t("chat.bypass.label") }}</span>
    <span class="bypass-dot" :class="{ on: modelValue }" aria-hidden="true" />
  </button>
</template>

<style scoped>
.bypass-pill {
  display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--surface-elevated);
  color: var(--text-secondary);
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.bypass-pill:hover { background: var(--hover-bg); }
.bypass-pill.on { color: var(--text-color); }
.bypass-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--text-disabled); }
.bypass-dot.on { background: var(--accent-success, #16a34a); }
</style>
```

- [ ] **Step 2: Test**

```ts
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import BypassPill from "../components/chat/BypassPill.vue";

describe("BypassPill", () => {
  it("renders on/off state via class", () => {
    const on = mount(BypassPill, { props: { modelValue: true } });
    expect(on.classes()).toContain("on");
    const off = mount(BypassPill, { props: { modelValue: false } });
    expect(off.classes()).not.toContain("on");
  });

  it("emits the toggled value on click", async () => {
    const wrapper = mount(BypassPill, { props: { modelValue: false } });
    await wrapper.trigger("click");
    expect(wrapper.emitted("update:modelValue")).toEqual([[true]]);
  });
});
```

- [ ] **Step 3: Run + commit**

```bash
bun run test src/__tests__/bypassPill.test.ts
git add src/components/chat/BypassPill.vue src/__tests__/bypassPill.test.ts
git -c core.autocrlf=false commit -m "feat(chat): BypassPill toggle component + tests

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 11: Wire pills into ChatComposer

**Files:**
- Modify: `src/components/chat/ChatComposer.vue`

- [ ] **Step 1: Locate the model picker row**

Read `ChatComposer.vue`. Find where `ModelSelector` (or similar) is rendered. The pills go in the same flex row.

- [ ] **Step 2: Add imports + bindings**

```vue
<script setup lang="ts">
// existing imports...
import ModePill from "./ModePill.vue";
import BypassPill from "./BypassPill.vue";
import { useChatStore } from "../../stores/chat";
import { storeToRefs } from "pinia";

const chatStore = useChatStore();
const { currentSession } = storeToRefs(chatStore);

const currentMode = computed({
  get: () => currentSession.value?.mode ?? "implement",
  set: (mode) => currentSession.value && chatStore.setMode(currentSession.value.id, mode),
});

const currentBypass = computed({
  get: () => currentSession.value?.bypassPermissions ?? true,
  set: (enabled) => currentSession.value && chatStore.setBypassPermissions(currentSession.value.id, enabled),
});
</script>
```

Substitute `currentSession` for whatever Locus's chat store exposes — likely `activeSession` or `selectedSession`.

In the template, add after `<ModelSelector ... />`:

```vue
<ModePill v-model="currentMode" />
<BypassPill v-model="currentBypass" />
```

- [ ] **Step 3: Verify**

```bash
bun run typecheck
bun run build  # smoke test that Vue compiles
```

Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/ChatComposer.vue
git -c core.autocrlf=false commit -m "feat(chat): mount ModePill and BypassPill in composer

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 12: Per-message mode border + system-notice rendering

**Files:**
- Modify: `src/components/chat/ChatTranscript.vue` (or wherever messages render)
- Modify: chat message type to carry `mode?: ChatMode`
- Modify: agent reply pipeline to stamp `mode` on each emitted message

- [ ] **Step 1: Add `mode` to message type**

In the message type definition (likely in `src/types.ts` or `src/stores/chat.ts`):

```ts
export interface Message {
  // existing fields...
  mode?: ChatMode;
}
```

- [ ] **Step 2: Stamp mode on outgoing user messages**

In the send-message action in `src/stores/chat.ts`:

```ts
function appendUserMessage(sessionId: string, text: string) {
  const session = sessions.value.find(s => s.id === sessionId);
  if (!session) return;
  session.messages.push({
    // existing fields...
    mode: session.mode,
  });
}
```

For assistant messages, the backend should stamp them with the session's mode. Modify `src-tauri/src/agent/instance/mod.rs` where assistant messages are emitted to include `mode: session.chat_mode` in the message payload struct (find `pub struct ChatMessage` or equivalent, add `pub mode: Option<ChatMode>` with serde camelCase rename).

- [ ] **Step 3: Render the left border**

In the chat message template (search `ChatTranscript.vue` for `message-bubble` or similar class):

```vue
<div
  class="message-bubble"
  :style="{
    borderLeftWidth: message.mode ? '2px' : '0',
    borderLeftStyle: 'solid',
    borderLeftColor: message.mode ? modeColor(message.mode) : 'transparent',
  }"
>
  ...
</div>
```

Add helper:
```ts
function modeColor(mode: ChatMode): string {
  return CHAT_MODES.find(m => m.id === mode)?.color ?? "transparent";
}
```

- [ ] **Step 4: Render system_notice messages**

In the same transcript template, add a branch:

```vue
<template v-if="message.role === 'system_notice'">
  <div class="system-notice" :data-key="message.text">
    {{ t(message.text, message.params ?? {}) }}
  </div>
</template>
```

Style:
```css
.system-notice {
  text-align: center;
  font-size: 11px;
  color: var(--text-secondary);
  padding: 6px 0;
  font-style: italic;
}
```

- [ ] **Step 5: Verify visually + commit**

```bash
bun run build
git add src/components/chat/ChatTranscript.vue src/stores/chat.ts src/types.ts src-tauri/src/agent/instance/mod.rs
git -c core.autocrlf=false commit -m "feat(chat): per-message mode color border + system-notice rendering

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 13: i18n strings (en + zh)

**Files:**
- Modify: `src/language/en.json`
- Modify: `src/language/zh.json`

- [ ] **Step 1: Add English strings**

Append before the closing `}` of `src/language/en.json`:

```json
  "chat.mode.plan.label": "Plan",
  "chat.mode.plan.desc": "Investigate and propose. No edits.",
  "chat.mode.research.label": "Research",
  "chat.mode.research.desc": "Gather info with web access. No edits.",
  "chat.mode.implement.label": "Implement",
  "chat.mode.implement.desc": "Full toolset. Make changes.",
  "chat.mode.debug.label": "Debug",
  "chat.mode.debug.desc": "Diagnose live Unity issues. Edits allowed.",
  "chat.mode.switched": "▸ Switched to {mode} mode",
  "chat.bypass.label": "Bypass",
  "chat.bypass.titleOn": "Bypass on — tool confirmations skipped",
  "chat.bypass.titleOff": "Bypass off — confirmations follow tool rules",
  "chat.bypass.on": "⚡ Bypass turned ON — tool confirmations skipped",
  "chat.bypass.off": "○ Bypass turned OFF — confirmations enabled per tool rules",
  "settings.agentBehavior.defaultChatMode": "Default chat mode",
  "settings.agentBehavior.defaultChatModeDesc": "Mode applied to newly created conversations",
```

- [ ] **Step 2: Add Chinese strings**

Append before the closing `}` of `src/language/zh.json`:

```json
  "chat.mode.plan.label": "规划",
  "chat.mode.plan.desc": "调研并提出方案。不修改文件。",
  "chat.mode.research.label": "研究",
  "chat.mode.research.desc": "联网收集信息。不修改文件。",
  "chat.mode.implement.label": "实现",
  "chat.mode.implement.desc": "完整工具集。执行修改。",
  "chat.mode.debug.label": "调试",
  "chat.mode.debug.desc": "诊断 Unity 运行时问题。允许编辑。",
  "chat.mode.switched": "▸ 已切换至 {mode} 模式",
  "chat.bypass.label": "免确认",
  "chat.bypass.titleOn": "免确认已开启 — 跳过工具确认",
  "chat.bypass.titleOff": "免确认已关闭 — 按工具规则确认",
  "chat.bypass.on": "⚡ 免确认已开启 — 跳过工具确认",
  "chat.bypass.off": "○ 免确认已关闭 — 按工具规则确认",
  "settings.agentBehavior.defaultChatMode": "默认对话模式",
  "settings.agentBehavior.defaultChatModeDesc": "新建对话采用的默认模式",
```

- [ ] **Step 3: Verify + commit**

```bash
bun run typecheck
git add src/language/en.json src/language/zh.json
git -c core.autocrlf=false commit -m "feat(i18n): chat mode + bypass strings (en, zh)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 14: Settings UI — workspace default mode

**Files:**
- Modify: existing agent-behavior settings panel. Find it:
  ```bash
  grep -rn "approvalBehaviorList\|AgentBehavior" src/components/settings
  ```
  If a dedicated `AgentBehavior.vue` doesn't exist, add the new setting next to whatever component renders the approval behavior toggles.

- [ ] **Step 1: Add a segmented control**

```vue
<div class="settings-row">
  <div class="settings-label">
    <span>{{ t("settings.agentBehavior.defaultChatMode") }}</span>
    <span class="settings-desc">{{ t("settings.agentBehavior.defaultChatModeDesc") }}</span>
  </div>
  <BaseSegmented
    size="sm"
    :model-value="defaultChatMode"
    :options="CHAT_MODES.map(m => ({ value: m.id, label: t(m.labelKey) }))"
    @update:model-value="onChangeDefaultChatMode"
  />
</div>
```

In the component's `<script setup>`:

```ts
import { ref, onMounted } from "vue";
import { CHAT_MODES, type ChatMode } from "../../types";
import { getDefaultChatMode, setDefaultChatMode } from "../../services/chatMode";

const defaultChatMode = ref<ChatMode>("implement");
onMounted(async () => { defaultChatMode.value = await getDefaultChatMode(); });
async function onChangeDefaultChatMode(value: string) {
  defaultChatMode.value = value as ChatMode;
  await setDefaultChatMode(value as ChatMode);
}
```

- [ ] **Step 2: Verify + commit**

```bash
bun run typecheck && bun run build
git add src/components/settings/  # the file you modified
git -c core.autocrlf=false commit -m "feat(settings): workspace default chat mode selector

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 15: Manual smoke + PR

- [ ] **Step 1: Run full test suites**

```bash
cd src-tauri && cargo test --lib --no-fail-fast 2>&1 | tail -5
cd .. && bun run typecheck
bun run test
```

Expected: all green.

- [ ] **Step 2: Build the installer**

```bash
bun tauri build 2>&1 | tail -5
```

Expected: produces `src-tauri/target/release/bundle/nsis/locus_0.2.15_x64-setup.exe`.

- [ ] **Step 3: Document manual smoke in PR description draft**

Create the smoke checklist (paste into PR body, do NOT save to repo):
```
- Install build, open new conversation → assert default is Implement + Bypass on (pill state)
- Switch to Plan via composer pill → ask "implement feature X" → assert agent outputs a plan and does NOT call write/edit/bash
- Switch to Implement → same prompt → assert agent attempts edits
- Toggle Bypass off in Implement → ask "create a new file" → assert confirmation modal fires
- Switch to Debug → introduce a deliberate Unity NRE → assert agent uses unity_run_states + edit, does NOT call write or bash
- Verify mode color border appears on each message; verify system-notice appears on mode/bypass changes
- Verify Settings → Agent behavior → Default chat mode persists across app restart
```

- [ ] **Step 4: Push + open PR**

```bash
git push -u origin feat/chat-modes
gh pr create -R r1n7aro/Locus --base main --head VibeWithPhil:feat/chat-modes \
  --title "feat: chat-level modes (Plan/Research/Implement/Debug) + bypass toggle" \
  --body "$(cat <<'EOF'
## Summary
Bring mode-aware development to the Locus chat composer with a bypass-permissions quick toggle, mapping to the *Security improvements — Enhanced tool permission controls* roadmap item.

## What this PR adds
- Four chat modes (Plan / Research / Implement / Debug) with tool allow-lists and per-mode system-prompt fragments
- Composer pills next to model picker: mode dropdown + bypass toggle
- Per-conversation persistence + workspace-default setting
- Per-message color border indicating which mode produced it
- System-notice messages on mode/bypass switches

## Spec + plan
- Design: docs/superpowers/specs/2026-05-22-chat-modes-and-bypass-design.md
- Plan: docs/superpowers/plans/2026-05-22-chat-modes-and-bypass.md

## Test plan
- cargo test --lib (all passing, includes new ChatMode tests)
- bun run test (all passing, includes ModePill, BypassPill, chat-store tests)
- Manual smoke (listed in plan Task 15 Step 3)

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 5: Verify PR URL is returned and ready for review.**

---

## Self-Review (completed)

**Spec coverage:**
- Four modes with tool matrix ✓ Task 2 (chat_mode.rs)
- System-prompt fragments ✓ Task 2 (PROMPT_* constants)
- Composer pill UI ✓ Tasks 9, 10, 11
- Per-message color border ✓ Task 12
- System-notice on mode/bypass switch ✓ Task 8 (store) + Task 12 (render)
- Per-conversation persistence ✓ Tasks 3 (backend) + 8 (frontend)
- Workspace default ✓ Tasks 6 (backend) + 14 (UI)
- Bypass overrides global mode ✓ Task 5 step 4
- Legacy session default = current behavior ✓ Task 5 step 4 derivation
- Token-saving via tool filter ✓ Task 5 step 3 (filter happens before LLM submit)

**Placeholder scan:** Two locations use language like "find via grep" or "substitute the real name" — these are intentional discovery steps (the codebase has multiple plausible names and the implementer must look one up). Each one specifies the exact grep command to run. Not blocking.

**Type consistency:** `ChatMode` is the canonical name across Rust (`enum ChatMode`), TypeScript (`type ChatMode`), and serde-serialized strings ("plan"/"research"/"implement"/"debug"). Property names match: `chat_mode`/`bypass_permissions` (Rust) ↔ `mode`/`bypassPermissions` (TS) with explicit serde rename where needed. Service functions use camelCase parameter names matching Tauri's invoke convention.

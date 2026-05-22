# Chat-Level Modes + Bypass Toggle Design

**Status:** Spec — pending user approval before writing implementation plan.
**Author:** Claude Opus 4.7 (1M context) with @VibeWithPhil.
**Target branch:** `feat/chat-modes` off upstream `main`.
**Upstream pitch:** maps to roadmap item *"Security improvements — Enhanced tool permission controls and safety review mechanisms"*.

## Goal

Bring mode-aware development (Claude Code / Cursor-style **Plan / Research / Implement / Debug** modes) into the Locus chat interface, with a chat-bound bypass-permissions toggle, so users can scope what tools the agent uses per conversation and quickly opt in or out of confirmation prompts without leaving the composer.

## Why now

1. The user is testing Locus on real Unity work and needs the agent's tool surface scoped to the task at hand (planning a feature is a different problem than fixing a runtime bug).
2. The bypass capability already exists in Locus (`Settings → Permissions → Tool execution mode`) but is buried; making it a one-click composer pill matches mainstream agent UX (Claude Code, Cursor, Cline).
3. Locus's roadmap explicitly lists *"Enhanced tool permission controls"* under *"Security improvements"* — this PR is a credible contribution toward that line item.

## Non-goals

- No new tools are added; modes only filter existing tools.
- No change to the underlying authentication/OAuth flow.
- No multi-mode workflows (e.g., "auto-switch Plan → Implement after approval"). Modes are user-driven.
- No mode-per-message slash commands (e.g., `/plan-do-this`). Modes are per-conversation.

---

## Modes

Four modes ship. Each is defined by a **tool allow-list** and a **system-prompt fragment**.

### Plan

> You are in **Plan mode**. Investigate the codebase and propose a clear, step-by-step approach. Do not modify files or run mutating commands — write/edit/bash and Unity execute tools are disabled in this mode. Use read/grep/list and `knowledge_query`/`knowledge_read` to gather context, and `unity_yaml_*` tools to inspect assets. Conclude with a numbered plan the user can review and approve before switching to Implement mode.

**Allow:** `read`, `grep`, `list`, `graph_view`, `todowrite`, `ask_user_question`, `task`, `knowledge_list`, `knowledge_query`, `knowledge_read`, `skill_list`, `unity_yaml_list`, `unity_yaml_search`, `unity_yaml_read`, `unity_ref_search`, `unity_asset_search`.

### Research

> You are in **Research mode**. Gather information thoroughly. You have `web_fetch` plus all read-only tools. Mutating tools are disabled. Cite sources for external claims. End with a synthesis and any follow-up questions.

**Allow:** Plan's tools + `web_fetch`.

### Implement (default for new conversations)

> You are in **Implement mode**. Full toolset available. Use `todowrite` for multi-step work. After meaningful changes, run tests or `unity_recompile` to verify. Keep edits surgical — small, reviewable diffs.

**Allow:** all 30 tools.

### Debug

> You are in **Debug mode**. Focus on diagnosing live issues. You have read tools, `edit` (for targeted fixes), and Unity runtime tools (`unity_execute`, `unity_run_states`, `unity_recompile`). New-file creation and shell are disabled. Reproduce the bug first, propose the minimal fix, apply via `edit`, then re-verify with the same reproduction steps.

**Allow:** all Plan tools + `edit`, `unity_execute`, `unity_run_states`, `unity_recompile`.

### Tool matrix (canonical)

| Tool | Plan | Research | Implement | Debug |
|---|---|---|---|---|
| `read`, `grep`, `list`, `graph_view` | ✅ | ✅ | ✅ | ✅ |
| `todowrite`, `ask_user_question`, `task` | ✅ | ✅ | ✅ | ✅ |
| `web_fetch` | ❌ | ✅ | ✅ | ❌ |
| `knowledge_list`, `knowledge_query`, `knowledge_read` | ✅ | ✅ | ✅ | ✅ |
| `knowledge_create`, `knowledge_edit`, `knowledge_delete`, `knowledge_move` | ❌ | ❌ | ✅ | ❌ |
| `skill_list` | ✅ | ✅ | ✅ | ✅ |
| `skill_create`, `skill_reload` | ❌ | ❌ | ✅ | ❌ |
| `write` | ❌ | ❌ | ✅ | ❌ |
| `edit` | ❌ | ❌ | ✅ | ✅ |
| `bash` | ❌ | ❌ | ✅ | ❌ |
| `unity_yaml_list`, `unity_yaml_search`, `unity_yaml_read` | ✅ | ✅ | ✅ | ✅ |
| `unity_ref_search`, `unity_asset_search` | ✅ | ✅ | ✅ | ✅ |
| `unity_execute`, `unity_run_states`, `unity_recompile` | ❌ | ❌ | ✅ | ✅ |

---

## Bypass toggle

Independent boolean per conversation. When on, overrides the global permission mode and per-tool `ask`/`auto` settings for that conversation only — no tool confirmation prompts fire.

When off, the existing logic in `agent/instance/mod.rs:7730-7744` applies:
1. Global mode is treated as `"ask"` regardless of the workspace setting.
2. Per-tool mode (`auto` / `ask`) gates each call.
3. Tool defaults (`write`/`edit`/`bash`/`unity_execute` default to `ask`) gate calls without an explicit per-tool setting.

Mode and bypass are orthogonal:
- **Plan + Bypass on**: read tools run silently (they were `auto` anyway).
- **Plan + Bypass off**: read tools still run silently. The setting matters mostly for Implement mode.
- **Implement + Bypass off**: every `write`/`edit`/`bash`/`unity_execute` triggers the existing confirmation modal.
- **Implement + Bypass on**: full speed, no prompts.

---

## UI

### Composer pill row (bottom of chat)

```
┌──────────────────────────────────────────────────────────────────┐
│ [textarea — type your message…]                                  │
├──────────────────────────────────────────────────────────────────┤
│ [Model: Opus 4.7 ▾] [Mode: Plan ▾] [⚡ Bypass ●]      [Send ↑]   │
└──────────────────────────────────────────────────────────────────┘
```

- **Model picker**: existing component, unchanged.
- **Mode pill**: new dropdown. Shows current mode name. Click opens menu of four modes; hovering a menu item shows its one-line description.
- **Bypass pill**: new toggle. Single-click flip. Colored dot indicates state — `--accent-success` (green) on, `--text-disabled` (gray) off. Icon `⚡` (Lucide `zap`) for the "fast/no-prompts" affordance.

### Per-mode color border

Each mode has a 2px left border color on:
- The Mode pill itself (when that mode is active).
- Every chat message bubble produced under that mode (user and assistant).

Colors (Locus existing palette):
- Plan: `--accent-info` (blue, `#2d6cdf`)
- Research: `--accent-violet` (or fallback to `--accent-info` if absent)
- Implement: `--accent-success` (green)
- Debug: `--accent-warning` (amber)

### Mode-switch in-chat notification

When mode changes mid-conversation, insert a system message in the chat history:
```
▸ Switched to Plan mode at 14:23
```
Styled as the existing `system-notice` chat message variant. Stored as a message with `role: "system_notice"` and `text` containing the localization key + timestamp.

### Bypass-toggle in-chat notification

When bypass flips:
```
⚡ Bypass turned ON — tool confirmations skipped
○ Bypass turned OFF — confirmations enabled per tool rules
```
Same `system_notice` mechanism.

### Where this UI lives

- **Standalone chat (`src/components/chat/SessionPanel.vue`** or wherever the composer is): pill row already exists; add Mode + Bypass pills next to the model picker.
- **Unity-embedded chat**: shares the same Vue component as standalone (per the README), so it inherits the pill row automatically. No separate Unity-side UI work.

---

## Persistence

### Per-conversation

Add to conversation metadata (`Session` / `Conversation` model — backend in `src-tauri/src/session/`, frontend in `src/stores/chat.ts` or equivalent):

```ts
interface ConversationModes {
  mode: "plan" | "research" | "implement" | "debug";
  bypassPermissions: boolean;
}
```

Stored alongside existing per-conversation fields (model, title, etc.) in SQLite via existing `SessionStore`.

### Workspace default

Add one workspace-level setting:
```
default_chat_mode: "plan" | "research" | "implement" | "debug"  // default: "implement"
```

Stored alongside other workspace settings (`workspace_config.json` or similar). Bypass default is **not** workspace-overridable — it follows the existing global `tool_permission_mode.txt` (which defaults to `"auto"`).

### Migrations

Existing conversations without mode metadata default to:
- `mode: "implement"` — the no-restriction mode, matching today's everything-allowed behavior.
- `bypassPermissions: derived from the global setting at first read` — i.e., `bypassPermissions = (tool_permission_mode == "auto")`. This preserves *exact* current behavior for users whether they have global=auto (default) or global=ask (rare opt-in).

No SQL schema migration needed if we use optional/`Option<>` fields on read and populate the default at-rest on first save.

---

## Implementation surface

### Frontend (Vue + TypeScript)

| Path | Status | Notes |
|---|---|---|
| `src/components/chat/SessionPanel.vue` (or wherever composer lives) | MODIFY | Add Mode + Bypass pills to footer |
| `src/components/chat/ModePill.vue` | NEW | Mode dropdown component with descriptions |
| `src/components/chat/BypassPill.vue` | NEW | Bypass toggle pill |
| `src/components/chat/MessageBubble.vue` (or equivalent) | MODIFY | Add 2px left border colored per `message.mode` |
| `src/stores/chat.ts` | MODIFY | Add `mode`/`bypass` to Conversation state; setter actions |
| `src/composables/useSettingsState.ts` | MODIFY | Add `defaultChatMode` workspace setting |
| `src/components/settings/AgentBehavior.vue` (or wherever) | MODIFY | Workspace default mode selector |
| `src/language/en.json`, `zh.json` | MODIFY | Mode names, descriptions, system-notice strings, prompt fragments |

### Backend (Rust)

| Path | Status | Notes |
|---|---|---|
| `src-tauri/src/agent/chat_mode.rs` | NEW | `ChatMode` enum, allow-list per mode (pure data), system-prompt fragment lookup |
| `src-tauri/src/agent/chat_mode_tests.rs` (or inline) | NEW | Unit tests for tool filtering and prompt assembly |
| `src-tauri/src/agent/instance/mod.rs` | MODIFY | Filter `tools` registry by mode allow-list per turn; append mode prompt fragment to system prompt; override `global_mode` to `"auto"` if `bypassPermissions == true` for the conversation |
| `src-tauri/src/session/store.rs` | MODIFY | Persist `mode` + `bypass_permissions` per session |
| `src-tauri/src/commands/session.rs` | MODIFY | Expose `set_chat_mode` and `set_bypass_permissions` Tauri commands |
| `src-tauri/src/config.rs` | MODIFY | Add `default_chat_mode` workspace setting |

### File-count budget

- Frontend: ~4 new + 5 modified
- Backend: ~2 new + 4 modified
- i18n: 2 files modified
- Tests: 1 new Rust test module + extensions to existing Vitest

Estimated total: **~600 LOC** across ~15 files.

---

## Validation plan

Per the user's repeated emphasis on validation:

1. **Rust unit tests** (`cargo test`):
   - `chat_mode::tests::plan_excludes_write_edit_bash` — assert Plan's allow-list does NOT contain mutating tools.
   - `chat_mode::tests::implement_includes_all_tools` — assert Implement allow-list == universe of tool names.
   - `chat_mode::tests::system_prompt_fragment_includes_mode_name` — assert fragment for each mode contains the mode name string.
   - `chat_mode::tests::filter_tools_removes_disallowed` — pass a tool registry + mode, assert filtered registry excludes disallowed.
   - `chat_mode::tests::bypass_overrides_global_mode_to_auto` — assert when `bypass == true`, `permission_requires_confirm` returns false regardless of global mode setting.

2. **Vitest unit tests** (frontend):
   - `chat.store.spec.ts` — mode/bypass setters persist to conversation state; switching mode emits a system notice.
   - `ModePill.spec.ts` — clicking option triggers `update:mode` event with the right value.

3. **Manual smoke** (documented in `tests/scripts/run-chat-modes-smoke.md`):
   - Open new conversation → assert default is Implement + Bypass on.
   - Switch to Plan → ask agent to "implement feature X" → assert agent outputs a plan and does NOT attempt write/edit/bash.
   - Switch to Implement → ask same → assert agent makes edits.
   - Toggle Bypass off in Implement → ask agent to "create a new file" → assert confirmation modal fires.
   - Switch to Debug → cause a Unity NRE → ask agent to fix → assert agent uses `unity_run_states` and `edit` but does NOT call `write` or `bash`.

4. **Token-saving sanity check**:
   - Measure tool-schema bytes sent to LLM in Implement vs Plan modes. Expect ~40% reduction in Plan.

---

## Open risks

1. **Mode-switch race**: if user switches mode mid-turn, the in-flight turn finishes under the old mode. Tools the new mode would have denied may still execute. Acceptable — switching is rare and the user-visible behavior is "the agent finished what it was doing and the next turn picks up the new mode."

2. **Conversation-metadata schema change**: existing conversations need graceful default values. Mitigated by using `Option<ChatMode>` on the Rust side with default-on-read = `Implement`.

3. **Color contrast for Mode borders**: 2px borders may fail WCAG AA on some themes. Mitigation: also include a text-only mode label in message metadata for non-visual indication, and use Locus' existing accent variables which are already accessibility-vetted.

4. **Token cost of repeated prompt fragments**: appending ~40 tokens of mode instructions on every turn = ~$0.001/turn at current Anthropic rates. Negligible.

5. **Upstream merge fit**: the roadmap line item is "Enhanced tool permission controls" *under discussion*, not in-progress. Maintainer may have a different design in mind. Mitigation: post a brief design proposal in a GitHub Discussion before submitting the PR.

---

## Out of scope (deliberate)

- Custom user-defined modes (could be added later if requested).
- Per-skill tool restrictions (skills are orthogonal).
- Mode-based context-window budget tuning.
- Mode auto-detection from user phrasing (heuristic-based mode selection).
- Slash-command syntax `/mode plan` (the dropdown is the canonical UX).

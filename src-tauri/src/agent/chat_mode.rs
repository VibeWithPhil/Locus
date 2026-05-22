//! Chat-bound modes (Plan / Research / Implement / Debug).
//!
//! Each mode defines a tool allow-list and a system-prompt fragment that
//! is appended to the base prompt on every turn. Modes are pure data —
//! no I/O, easy to unit test.

use serde::{Deserialize, Serialize};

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

// RESEARCH_TOOLS = READ_TOOLS + ["web_fetch"].
// Keep aligned with READ_TOOLS when adding read-only tools.
const RESEARCH_TOOLS: &[&str] = &[
    "read", "grep", "list", "graph_view",
    "todowrite", "ask_user_question", "task",
    "knowledge_list", "knowledge_query", "knowledge_read",
    "skill_list",
    "unity_yaml_list", "unity_yaml_search", "unity_yaml_read",
    "unity_ref_search", "unity_asset_search",
    "web_fetch",
];

// IMPLEMENT_TOOLS = READ_TOOLS + KNOWLEDGE_MUTATION_TOOLS + SKILL_MUTATION_TOOLS
//                 + UNITY_RUNTIME_TOOLS + ["web_fetch", "write", "edit", "bash"].
// Keep aligned with READ_TOOLS when adding read-only tools.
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

// DEBUG_TOOLS = READ_TOOLS + ["edit"] + UNITY_RUNTIME_TOOLS.
// Keep aligned with READ_TOOLS when adding read-only tools.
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
    use std::collections::HashSet;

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
        for tool in ChatMode::Plan.allowed_tools() {
            assert!(research.allows(tool), "Research should allow all Plan tools, missing: {}", tool);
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
        for tool in ChatMode::Plan.allowed_tools() {
            assert!(debug.allows(tool), "Debug should allow all Plan tools, missing: {}", tool);
        }
    }

    #[test]
    fn prompt_fragments_mention_mode_name() {
        assert!(ChatMode::Plan.system_prompt_fragment().contains("Plan mode"));
        assert!(ChatMode::Research.system_prompt_fragment().contains("Research mode"));
        assert!(ChatMode::Implement.system_prompt_fragment().contains("Implement mode"));
        assert!(ChatMode::Debug.system_prompt_fragment().contains("Debug mode"));
    }
}

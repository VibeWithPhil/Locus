//! Policy: when should the agent loop auto-continue to fix Unity console
//! errors, and what preface (if any) should be prepended to a new user turn
//! to surface deferred warnings.
//!
//! All decision logic here is pure — no I/O, no global state, just inputs in,
//! `ContinuationDecision` out. The agent loop owns the `Continue` follow-up
//! and the message-injection plumbing; this module just decides "yes/no/why."

use serde::{Deserialize, Serialize};

use crate::unity_bridge::console_state::ConsoleEntryRecord;

/// Workspace-level configuration controlling console-driven auto-continuation.
///
/// Defaults intentionally preserve the pre-feature behavior except for the
/// errors-block-done case, which is the headline behavior of this feature:
/// when on, the agent loop will not declare a session "done" while Unity is
/// reporting blocking errors. Warnings deferral is off by default since it
/// changes the shape of the user's first turn unsolicited.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct ConsoleAutoFixConfig {
    #[serde(default = "default_errors_block")]
    pub errors_block_done: bool,
    #[serde(default)]
    pub warnings_defer: bool,
    #[serde(default = "default_max_attempts")]
    pub max_attempts: u32,
}

impl Default for ConsoleAutoFixConfig {
    fn default() -> Self {
        Self {
            errors_block_done: true,
            warnings_defer: false,
            max_attempts: 3,
        }
    }
}

fn default_errors_block() -> bool {
    true
}

fn default_max_attempts() -> u32 {
    3
}

/// What the agent loop should do at the session-end checkpoint, given the
/// current console state + retry attempt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ContinuationDecision {
    /// Normal completion — emit Done as usual.
    Stop,
    /// Inject a synthetic user message and re-run the agent. `reason` is the
    /// message body and should give the model enough context to act.
    Continue { reason: String },
    /// Errors persist but we hit the attempt cap. Surface `reason` to the
    /// user as a give-up notice and proceed to Done.
    GiveUp { reason: String },
}

/// Decide whether the agent should auto-continue, give up, or stop normally.
///
/// `attempt` is the 0-indexed retry count consumed so far in the current
/// session. The loop calls this each time a round completes; on
/// `Continue` it increments `attempt` before the next round.
pub fn decide_continuation(
    error_count: usize,
    attempt: u32,
    cfg: &ConsoleAutoFixConfig,
) -> ContinuationDecision {
    if !cfg.errors_block_done {
        return ContinuationDecision::Stop;
    }
    if error_count == 0 {
        return ContinuationDecision::Stop;
    }
    if attempt >= cfg.max_attempts {
        return ContinuationDecision::GiveUp {
            reason: format!(
                "Reached {} attempts to fix Unity console errors. Stopping to avoid an infinite loop.",
                cfg.max_attempts
            ),
        };
    }
    ContinuationDecision::Continue {
        reason: format!(
            "Unity console reports {} new error(s) since this session started. Investigate and fix them before declaring done.",
            error_count
        ),
    }
}

/// Build the session-start warning preface, if any. Returns `None` when the
/// warnings-defer policy is off OR when there are no pending warnings — both
/// cases mean "prepend nothing."
///
/// Caps the rendered list at 20 entries; the remaining count is shown as
/// "(+N more)" so very chatty Unity sessions don't drown out the user's prompt.
pub fn build_session_start_preface(
    warnings: &[ConsoleEntryRecord],
    cfg: &ConsoleAutoFixConfig,
) -> Option<String> {
    if !cfg.warnings_defer || warnings.is_empty() {
        return None;
    }
    let mut out = String::from(
        "Before the user's request: Unity console has the following warnings carried over from the previous session. Address them first, then proceed with the new request.\n\n",
    );
    let shown = warnings.iter().take(20);
    for (idx, entry) in shown.enumerate() {
        // `condition` can be multi-line; first line is the human-readable summary.
        let summary = entry.condition.lines().next().unwrap_or("");
        out.push_str(&format!("{}. {}\n", idx + 1, summary));
    }
    if warnings.len() > 20 {
        out.push_str(&format!("(+{} more)\n", warnings.len() - 20));
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::unity_bridge::console_state::ConsoleLevel;

    fn cfg(errors_on: bool, warnings_on: bool) -> ConsoleAutoFixConfig {
        ConsoleAutoFixConfig {
            errors_block_done: errors_on,
            warnings_defer: warnings_on,
            max_attempts: 3,
        }
    }

    fn warning(msg: &str) -> ConsoleEntryRecord {
        ConsoleEntryRecord {
            level: ConsoleLevel::Warning,
            condition: msg.into(),
            stack_trace: String::new(),
            timestamp: 0,
        }
    }

    #[test]
    fn stops_when_policy_off() {
        assert_eq!(
            decide_continuation(5, 0, &cfg(false, false)),
            ContinuationDecision::Stop,
        );
    }

    #[test]
    fn stops_when_no_errors() {
        assert_eq!(
            decide_continuation(0, 0, &cfg(true, false)),
            ContinuationDecision::Stop,
        );
    }

    #[test]
    fn continues_with_errors_under_attempt_cap() {
        match decide_continuation(2, 0, &cfg(true, false)) {
            ContinuationDecision::Continue { reason } => {
                assert!(
                    reason.contains("2 new error"),
                    "reason should reference the error count: {}",
                    reason
                );
            }
            other => panic!("expected Continue, got {:?}", other),
        }
    }

    #[test]
    fn continues_just_below_attempt_cap() {
        // attempt = max_attempts - 1 → still Continue, the cap is exclusive.
        match decide_continuation(1, 2, &cfg(true, false)) {
            ContinuationDecision::Continue { .. } => {}
            other => panic!("expected Continue at attempt=2, got {:?}", other),
        }
    }

    #[test]
    fn gives_up_at_attempt_cap() {
        match decide_continuation(2, 3, &cfg(true, false)) {
            ContinuationDecision::GiveUp { reason } => {
                assert!(
                    reason.contains("3 attempts"),
                    "give-up reason should reference the cap: {}",
                    reason
                );
            }
            other => panic!("expected GiveUp at attempt=cap, got {:?}", other),
        }
    }

    #[test]
    fn gives_up_above_attempt_cap() {
        // Defensive: even if the caller pushes attempt past the cap (shouldn't
        // happen, but the agent loop is async and races are possible), we
        // still give up rather than continuing forever.
        assert!(matches!(
            decide_continuation(1, 99, &cfg(true, false)),
            ContinuationDecision::GiveUp { .. },
        ));
    }

    #[test]
    fn warnings_preface_returns_none_when_policy_off() {
        let warnings = vec![warning("CS0618 deprecated")];
        assert!(build_session_start_preface(&warnings, &cfg(true, false)).is_none());
    }

    #[test]
    fn warnings_preface_returns_none_when_empty() {
        assert!(build_session_start_preface(&[], &cfg(true, true)).is_none());
    }

    #[test]
    fn warnings_preface_includes_each_summary_line() {
        let warnings = vec![warning("deprecated A"), warning("deprecated B")];
        let preface =
            build_session_start_preface(&warnings, &cfg(true, true)).expect("Some preface");
        assert!(preface.contains("1. deprecated A"));
        assert!(preface.contains("2. deprecated B"));
        assert!(!preface.contains("(+"));
    }

    #[test]
    fn warnings_preface_uses_first_line_only_of_multiline_condition() {
        let mut w = warning("first line");
        w.condition = "first line\nsecond line\nthird line".into();
        let preface = build_session_start_preface(&[w], &cfg(true, true)).expect("Some");
        assert!(preface.contains("1. first line"));
        assert!(!preface.contains("second line"));
    }

    #[test]
    fn warnings_preface_truncates_at_twenty_entries_with_remainder_summary() {
        let warnings: Vec<ConsoleEntryRecord> =
            (0..25).map(|i| warning(&format!("w{}", i))).collect();
        let preface = build_session_start_preface(&warnings, &cfg(true, true)).expect("Some");
        assert!(preface.contains("20. w19"), "should render the 20th entry");
        assert!(
            !preface.contains("21. w20"),
            "should not render past the cap",
        );
        assert!(preface.contains("(+5 more)"));
    }

    #[test]
    fn defaults_match_documented_intent() {
        let cfg = ConsoleAutoFixConfig::default();
        assert_eq!(cfg.errors_block_done, true);
        assert_eq!(cfg.warnings_defer, false);
        assert_eq!(cfg.max_attempts, 3);
    }

    #[test]
    fn serde_round_trip_preserves_all_fields() {
        let cfg = ConsoleAutoFixConfig {
            errors_block_done: false,
            warnings_defer: true,
            max_attempts: 7,
        };
        let json = serde_json::to_string(&cfg).expect("serialize");
        let restored: ConsoleAutoFixConfig = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(restored, cfg);
    }

    #[test]
    fn legacy_config_without_fields_deserializes_to_defaults() {
        // Workspace configs that predate this feature have no console_auto_fix
        // block at all — the field-level serde defaults must reconstruct the
        // documented defaults instead of failing.
        let legacy = "{}";
        let cfg: ConsoleAutoFixConfig = serde_json::from_str(legacy).expect("legacy");
        assert_eq!(cfg, ConsoleAutoFixConfig::default());
    }
}

//! Accumulator for Unity Editor console log entries streamed over the bridge.
//!
//! Keeps the most recent entries (bounded queue), counts errors and warnings
//! that have arrived since the last "session boundary," and lets the caller
//! drain pending warnings for surfacing on the next agent turn.

use std::collections::VecDeque;
use std::sync::Arc;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

const MAX_RETAINED_ENTRIES: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ConsoleLevel {
    Log,
    Warning,
    Error,
    Assert,
    Exception,
}

impl ConsoleLevel {
    pub fn is_blocking(self) -> bool {
        matches!(self, Self::Error | Self::Assert | Self::Exception)
    }

    pub fn is_warning(self) -> bool {
        matches!(self, Self::Warning)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConsoleEntryRecord {
    pub level: ConsoleLevel,
    pub condition: String,
    #[serde(default, rename = "stackTrace")]
    pub stack_trace: String,
    #[serde(default)]
    pub timestamp: i64,
}

#[derive(Debug, Default)]
pub struct ConsoleState {
    entries: VecDeque<ConsoleEntryRecord>,
    session_epoch: u64,
    boundary_epoch: u64,
}

impl ConsoleState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn record_update(&mut self, entries: impl IntoIterator<Item = ConsoleEntryRecord>) {
        for entry in entries {
            self.entries.push_back(entry);
            self.session_epoch = self.session_epoch.wrapping_add(1);
            while self.entries.len() > MAX_RETAINED_ENTRIES {
                self.entries.pop_front();
            }
        }
    }

    pub fn mark_session_boundary(&mut self) {
        self.boundary_epoch = self.session_epoch;
    }

    pub fn errors_since_boundary(&self) -> usize {
        self.entries_since_boundary()
            .filter(|e| e.level.is_blocking())
            .count()
    }

    pub fn warnings_since_boundary(&self) -> usize {
        self.entries_since_boundary()
            .filter(|e| e.level.is_warning())
            .count()
    }

    pub fn snapshot_blocking_since_boundary(&self) -> Vec<ConsoleEntryRecord> {
        self.entries_since_boundary()
            .filter(|e| e.level.is_blocking())
            .cloned()
            .collect()
    }

    pub fn take_pending_warnings(&mut self) -> Vec<ConsoleEntryRecord> {
        let drained: Vec<ConsoleEntryRecord> = self
            .entries
            .iter()
            .filter(|e| e.level.is_warning())
            .cloned()
            .collect();
        self.entries.retain(|e| !e.level.is_warning());
        drained
    }

    fn entries_since_boundary(&self) -> impl Iterator<Item = &ConsoleEntryRecord> {
        let skip = self.skip_count_for_boundary();
        self.entries.iter().skip(skip)
    }

    fn skip_count_for_boundary(&self) -> usize {
        let total_seen = self.session_epoch as usize;
        let since_boundary =
            (self.session_epoch.wrapping_sub(self.boundary_epoch)) as usize;
        let total_held = self.entries.len();
        let already_dropped = total_seen.saturating_sub(total_held);
        let boundary_index = total_seen.saturating_sub(since_boundary);
        boundary_index.saturating_sub(already_dropped)
    }
}

static GLOBAL_STATE: OnceLock<Arc<Mutex<ConsoleState>>> = OnceLock::new();

pub fn shared() -> Arc<Mutex<ConsoleState>> {
    GLOBAL_STATE
        .get_or_init(|| Arc::new(Mutex::new(ConsoleState::new())))
        .clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(level: ConsoleLevel, msg: &str) -> ConsoleEntryRecord {
        ConsoleEntryRecord {
            level,
            condition: msg.into(),
            stack_trace: String::new(),
            timestamp: 0,
        }
    }

    #[test]
    fn fresh_state_has_no_errors_or_warnings() {
        let s = ConsoleState::new();
        assert_eq!(s.errors_since_boundary(), 0);
        assert_eq!(s.warnings_since_boundary(), 0);
    }

    #[test]
    fn records_errors_since_boundary() {
        let mut s = ConsoleState::new();
        s.mark_session_boundary();
        s.record_update([
            entry(ConsoleLevel::Error, "NullReference"),
            entry(ConsoleLevel::Log, "info"),
            entry(ConsoleLevel::Warning, "deprecated"),
            entry(ConsoleLevel::Exception, "unhandled"),
        ]);
        assert_eq!(s.errors_since_boundary(), 2);
        assert_eq!(s.warnings_since_boundary(), 1);
    }

    #[test]
    fn mark_session_boundary_resets_count() {
        let mut s = ConsoleState::new();
        s.record_update([entry(ConsoleLevel::Error, "old")]);
        s.mark_session_boundary();
        assert_eq!(s.errors_since_boundary(), 0);
        s.record_update([entry(ConsoleLevel::Error, "new")]);
        assert_eq!(s.errors_since_boundary(), 1);
    }

    #[test]
    fn take_pending_warnings_drains_and_returns() {
        let mut s = ConsoleState::new();
        s.record_update([
            entry(ConsoleLevel::Warning, "w1"),
            entry(ConsoleLevel::Error, "e1"),
            entry(ConsoleLevel::Warning, "w2"),
        ]);
        let drained = s.take_pending_warnings();
        assert_eq!(drained.len(), 2);
        assert_eq!(drained[0].condition, "w1");
        assert_eq!(drained[1].condition, "w2");
        assert_eq!(s.warnings_since_boundary(), 0);
        assert_eq!(s.errors_since_boundary(), 1, "errors must survive draining warnings");
    }

    #[test]
    fn snapshot_blocking_includes_assert_and_exception() {
        let mut s = ConsoleState::new();
        s.mark_session_boundary();
        s.record_update([
            entry(ConsoleLevel::Error, "e"),
            entry(ConsoleLevel::Assert, "a"),
            entry(ConsoleLevel::Exception, "x"),
            entry(ConsoleLevel::Warning, "w"),
            entry(ConsoleLevel::Log, "l"),
        ]);
        let blocking = s.snapshot_blocking_since_boundary();
        assert_eq!(blocking.len(), 3);
        assert!(blocking.iter().any(|r| r.condition == "a"));
        assert!(blocking.iter().any(|r| r.condition == "x"));
    }

    #[test]
    fn enforces_max_retained_cap() {
        let mut s = ConsoleState::new();
        for i in 0..(MAX_RETAINED_ENTRIES + 50) {
            s.record_update([entry(ConsoleLevel::Log, &format!("msg{}", i))]);
        }
        assert_eq!(s.entries.len(), MAX_RETAINED_ENTRIES);
    }

    #[test]
    fn shared_returns_same_arc_across_calls() {
        let a = shared();
        let b = shared();
        assert!(Arc::ptr_eq(&a, &b));
    }
}

// Partial class that captures Unity console deltas
// (`Application.logMessageReceivedThreaded`) and pushes them to Locus
// desktop in throttled batches over the existing pipe.
//
// Two key constraints shape this code:
//
// 1. `logMessageReceivedThreaded` fires off the main thread. We can NOT
//    touch Editor APIs or `_currentWriter` directly from the callback;
//    the only safe operation off-main is queueing into the lock-free
//    `ConcurrentQueue`. The main-thread pump drains, builds the JSON,
//    and writes.
//
// 2. Unity can flood the console (e.g. a Player error spam loop). The
//    queue is bounded at 1000 entries and oldest-dropped on overflow;
//    the throttle ensures at most one send per 500ms.

using System;
using System.Collections.Generic;
using System.Collections.Concurrent;

using UnityEditor;
using UnityEngine;

namespace Locus
{
    public static partial class LocusBridge
    {
        private const int ConsoleQueueCap = 1000;
        private const double ConsoleFlushIntervalSeconds = 0.5;
        // Render at most 100 entries per flush so a single send doesn't dwarf
        // the rest of the pipe traffic. The cap is well above any sensible
        // throttle interval — if it's ever exceeded the dropped entries are
        // logged once so debugging the overflow path stays visible.
        private const int ConsoleEntriesPerFlushCap = 100;

        private static readonly ConcurrentQueue<ConsoleEntryRecord> _pendingConsoleEntries =
            new ConcurrentQueue<ConsoleEntryRecord>();
        private static double _nextConsoleFlushAt;
        private static long _consoleSessionEpoch;
        private static int _consoleQueueOverflowSignal;
        private static bool _consoleStateInitialized;

        /// <summary>
        /// Subscribe to Unity's threaded log delivery and schedule the
        /// throttled flush from `EditorApplication.update`. Idempotent
        /// (Initialize is called from `static LocusBridge()` and would also
        /// run on every domain reload otherwise).
        /// </summary>
        public static void InitializeConsoleState()
        {
            if (_consoleStateInitialized)
                return;
            _consoleStateInitialized = true;
            Application.logMessageReceivedThreaded += OnLogMessage;
            EditorApplication.update += PumpConsoleFlush;
        }

        private static void OnLogMessage(string condition, string stackTrace, LogType type)
        {
            var record = new ConsoleEntryRecord
            {
                level = LevelFromLogType(type),
                condition = condition ?? string.Empty,
                stackTrace = stackTrace ?? string.Empty,
                timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            };
            _pendingConsoleEntries.Enqueue(record);

            // Bound the queue. ConcurrentQueue doesn't expose a cheap Count
            // without lock-stepping all producers, but the .Count getter is
            // O(n) on net5+ and the off-main producer is the only writer
            // here — so under reasonable rates this is fine. On overflow,
            // drop OLDEST entries (TryDequeue) so the most recent state
            // wins; the Rust side already prefers latest.
            while (_pendingConsoleEntries.Count > ConsoleQueueCap)
            {
                if (_pendingConsoleEntries.TryDequeue(out _))
                {
                    System.Threading.Interlocked.Exchange(ref _consoleQueueOverflowSignal, 1);
                }
                else
                {
                    break;
                }
            }
        }

        private static string LevelFromLogType(LogType type)
        {
            switch (type)
            {
                case LogType.Error: return "error";
                case LogType.Assert: return "assert";
                case LogType.Warning: return "warning";
                case LogType.Log: return "log";
                case LogType.Exception: return "exception";
                default: return "log";
            }
        }

        private static void PumpConsoleFlush()
        {
            double now = EditorApplication.timeSinceStartup;
            if (now < _nextConsoleFlushAt)
                return;
            if (_pendingConsoleEntries.IsEmpty)
                return;

            // Reserve the next flush slot before draining so a long send
            // doesn't immediately retrigger us on the next update tick.
            _nextConsoleFlushAt = now + ConsoleFlushIntervalSeconds;

            List<ConsoleEntryRecord> drained = new List<ConsoleEntryRecord>(Math.Min(64, ConsoleEntriesPerFlushCap));
            int drainedCount = 0;
            while (drainedCount < ConsoleEntriesPerFlushCap
                   && _pendingConsoleEntries.TryDequeue(out ConsoleEntryRecord record))
            {
                drained.Add(record);
                drainedCount++;
            }

            if (drained.Count == 0)
                return;

            if (System.Threading.Interlocked.Exchange(ref _consoleQueueOverflowSignal, 0) == 1)
            {
                Debug.LogWarning("[Locus] Unity console queue overflowed; oldest entries dropped before flush.");
            }

            _consoleSessionEpoch++;
            var payload = new ConsoleStateMessage
            {
                type = "consoleStateUpdated",
                entries = drained.ToArray(),
                sessionEpoch = _consoleSessionEpoch,
            };

            string json;
            try
            {
                json = JsonUtility.ToJson(payload);
            }
            catch (Exception ex)
            {
                Debug.LogError("[Locus] Failed to serialize consoleStateUpdated: " + ex);
                return;
            }

            // Fire-and-forget: this runs on the main thread (Editor update),
            // and the SendRawJsonLineAsync helper acquires _writeLock so
            // concurrent sends are still safe.
            _ = SendRawJsonLineAsync(json);
        }
    }
}

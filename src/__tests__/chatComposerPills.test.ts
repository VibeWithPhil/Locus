import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// ChatView.vue is the integration point that fills the ChatComposer's
// `#footer-start` slot with the model picker — pills are mounted here, next to
// ModelEffortSelector, rather than inside the reusable ChatComposer shell.
const chatViewSrc = readFileSync(
  resolve(__dirname, "../components/ChatView.vue"),
  "utf8",
);

describe("ChatComposer mode + bypass wiring", () => {
  it("imports ModePill and BypassPill", () => {
    expect(chatViewSrc).toMatch(
      /import\s+ModePill\s+from\s+["']\.\/chat\/ModePill\.vue["']/,
    );
    expect(chatViewSrc).toMatch(
      /import\s+BypassPill\s+from\s+["']\.\/chat\/BypassPill\.vue["']/,
    );
  });

  it("renders both pills with v-model bindings", () => {
    expect(chatViewSrc).toMatch(/<ModePill\s+v-model="currentMode"/);
    expect(chatViewSrc).toMatch(/<BypassPill\s+v-model="currentBypass"/);
  });

  it("mounts the pills next to the model picker in the composer footer slot", () => {
    // ModelEffortSelector then ModePill then BypassPill in template order so
    // the visual row reads [Model] [Mode] [Bypass].
    const ordered = chatViewSrc.match(
      /<ModelEffortSelector[\s\S]*?<ModePill[\s\S]*?<BypassPill/,
    );
    expect(ordered).not.toBeNull();
  });

  it("wires currentMode setter to setSessionChatMode", () => {
    expect(chatViewSrc).toMatch(
      /chatStore\.setSessionChatMode\(sessionId,\s*mode\)/,
    );
  });

  it("wires currentBypass setter to setSessionBypassPermissions", () => {
    expect(chatViewSrc).toMatch(
      /chatStore\.setSessionBypassPermissions\(sessionId,\s*enabled\)/,
    );
  });

  it("guards on activeSessionId before calling setters", () => {
    // Both setters resolve sessionId from the store and skip the dispatch
    // when no session is active.
    const guardMatches = chatViewSrc.match(/if \(sessionId\) \{/g) ?? [];
    expect(guardMatches.length).toBeGreaterThanOrEqual(2);
  });

  it("hides the pills entirely when no session is active", () => {
    expect(chatViewSrc).toContain(
      "const hasActiveSessionForPills = computed(() => !!chatStore.activeSessionId);",
    );
    expect(chatViewSrc).toMatch(/v-if="hasActiveSessionForPills"/);
  });

  it("currentMode falls back to 'implement' when no override is set", () => {
    // effectiveChatMode is non-nullable in the store, but the ?? guard keeps
    // the getter safe if the store ever returns null/undefined.
    expect(chatViewSrc).toMatch(
      /get:\s*\(\)\s*=>\s*chatStore\.effectiveChatMode\s*\?\?\s*"implement"/,
    );
  });

  it("currentBypass treats a missing override as off", () => {
    expect(chatViewSrc).toMatch(
      /get:\s*\(\)\s*=>\s*chatStore\.sessionBypassPermissions\s*===\s*true/,
    );
  });
});

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const transcriptPath = resolve(
  __dirname,
  "../components/chat/ChatTranscript.vue",
);
const transcriptSrc = readFileSync(transcriptPath, "utf8");

const chatStorePath = resolve(__dirname, "../stores/chat.ts");
const chatStoreSrc = readFileSync(chatStorePath, "utf8");

describe("ChatTranscript mode rendering", () => {
  it("imports CHAT_MODES from the shared types module", () => {
    expect(transcriptSrc).toMatch(
      /import\s+\{\s*CHAT_MODES\s*\}\s+from\s+["']\.\.\/\.\.\/types["']/,
    );
  });

  it("applies a per-message left border via messageBorderStyle", () => {
    expect(transcriptSrc).toMatch(/function messageBorderStyle\s*\(/);
    expect(transcriptSrc).toContain("borderLeftWidth");
    expect(transcriptSrc).toMatch(
      /:style="messageBorderStyle\(group\.items\[0\]!\.message\)"/,
    );
  });

  it("leaves legacy messages (no `mode` stamp) without a border", () => {
    // modeColor returns null when message.mode is missing → messageBorderStyle
    // sets borderLeftWidth: "0" so older messages don't get a stray stripe.
    expect(transcriptSrc).toMatch(
      /borderLeftWidth:\s*"0",\s*borderLeftStyle:\s*"solid",\s*borderLeftColor:\s*"transparent"/,
    );
  });

  it("branches on role === 'system_notice' before rendering bubbles", () => {
    expect(transcriptSrc).toMatch(/isSystemNoticeGroup\(group\)/);
    expect(transcriptSrc).toMatch(/group\.role === "system_notice"/);
  });

  it("renders system_notice rows with a dedicated class", () => {
    expect(transcriptSrc).toContain('class="chat-transcript-system-notice"');
    expect(transcriptSrc).toMatch(/\.chat-transcript-system-notice \{/);
  });

  it("interpolates named noticeParams placeholders locally", () => {
    // Locus's t() only handles positional {0}/{1}; renderSystemNotice does the
    // {mode} → localized-label substitution itself.
    expect(transcriptSrc).toMatch(/function renderSystemNotice\(/);
    expect(transcriptSrc).toContain("message.noticeParams");
    expect(transcriptSrc).toMatch(
      /key === "mode"\s*\?\s*t\(`chat\.mode\.\$\{value\}\.label`\)/,
    );
    expect(transcriptSrc).toMatch(/out\.split\(`\{\$\{key\}\}`\)\.join\(display\)/);
  });
});

describe("ChatTranscript mode stamping (chat store integration)", () => {
  it("stamps the active mode onto user messages when they are appended", () => {
    expect(chatStoreSrc).toMatch(
      /mode:\s*effectiveChatMode\.value,?\s*\}\);/,
    );
  });

  it("stamps assistant messages via stampMessageMode when applying stream mutations", () => {
    expect(chatStoreSrc).toMatch(/function stampMessageMode\(/);
    // Both pushMessage and upsertMessage paths must go through the helper.
    expect(chatStoreSrc).toMatch(
      /case "pushMessage":\s*messages\.value = replaceMessageById\(\s*messages\.value,\s*stampMessageMode\(m\.message\),\s*\)/,
    );
    expect(chatStoreSrc).toMatch(
      /case "upsertMessage":\s*messages\.value = replaceMessageById\(\s*messages\.value,\s*stampMessageMode\(m\.message\),\s*\)/,
    );
  });

  it("skips stamping for tool and system_notice messages", () => {
    expect(chatStoreSrc).toMatch(
      /if \(message\.role !== "user" && message\.role !== "assistant"\) return message;/,
    );
  });

  it("preserves an existing mode stamp rather than overwriting it", () => {
    expect(chatStoreSrc).toMatch(/if \(message\.mode != null\) return message;/);
  });
});

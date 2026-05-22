import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const cwd = process.cwd();

function read(relPath: string) {
  return readFileSync(resolve(cwd, relPath), "utf8");
}

describe("ModePill component", () => {
  const source = read("src/components/chat/ModePill.vue");

  it("declares a v-model contract for ChatMode", () => {
    expect(source).toContain("modelValue: ChatMode;");
    expect(source).toContain('"update:modelValue": [value: ChatMode];');
  });

  it("imports the shared CHAT_MODES table from types", () => {
    expect(source).toContain(
      'import { CHAT_MODES, type ChatMode } from "../../types";',
    );
  });

  it("uses the localized labelKey + descriptionKey from CHAT_MODES entries", () => {
    expect(source).toContain("t(current.labelKey)");
    expect(source).toContain("t(m.labelKey)");
    expect(source).toContain("t(m.descriptionKey)");
  });

  it("renders a trigger button that toggles the dropdown", () => {
    expect(source).toContain('class="mode-trigger"');
    expect(source).toMatch(/@click="open = !open"/);
    expect(source).toMatch(/:aria-expanded="open"/);
  });

  it("renders a menu option per CHAT_MODES entry", () => {
    expect(source).toMatch(/v-for="m in CHAT_MODES"/);
    expect(source).toContain('class="mode-option"');
    expect(source).toContain('@click="pick(m.id)"');
  });

  it("only emits update:modelValue when the picked mode differs", () => {
    // The pick function must guard against re-emitting the current value, so
    // toggling to the same mode produces no event.
    expect(source).toMatch(
      /if \(mode !== props\.modelValue\) emit\("update:modelValue", mode\)/,
    );
  });

  it("closes the menu after picking a mode (no double-open after selection)", () => {
    expect(source).toMatch(/open\.value = false/);
  });

  it("colors the trigger and option strips from the CHAT_MODES color tokens", () => {
    expect(source).toMatch(/:style="\{ borderLeftColor: current\.color \}"/);
    expect(source).toMatch(/:style="\{ borderLeftColor: m\.color \}"/);
  });

  it("falls back to the Implement entry when the current mode is not in CHAT_MODES", () => {
    // Implement is index 2 in the table — guard against an out-of-range prop
    // (e.g. a future ChatMode literal added to the union but not yet to the table).
    expect(source).toContain(
      "CHAT_MODES.find((m) => m.id === props.modelValue) ?? CHAT_MODES[2]",
    );
  });
});

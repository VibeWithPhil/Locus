import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const cwd = process.cwd();

function read(relPath: string) {
  return readFileSync(resolve(cwd, relPath), "utf8");
}

describe("BypassPill component", () => {
  const source = read("src/components/chat/BypassPill.vue");

  it("declares a v-model contract for a boolean", () => {
    expect(source).toContain("modelValue: boolean;");
    expect(source).toContain('"update:modelValue": [value: boolean];');
  });

  it("toggles the value on click rather than emitting a constant", () => {
    expect(source).toContain(
      `@click="emit('update:modelValue', !modelValue)"`,
    );
  });

  it("binds the on/off class to modelValue so callers can style by state", () => {
    expect(source).toContain(':class="{ on: modelValue }"');
  });

  it("uses an accessible button with aria-pressed for the toggle state", () => {
    expect(source).toContain('type="button"');
    expect(source).toContain(':aria-pressed="modelValue"');
  });

  it("swaps the tooltip text between the on and off i18n keys", () => {
    expect(source).toContain(
      `t(modelValue ? 'chat.bypass.titleOn' : 'chat.bypass.titleOff')`,
    );
  });

  it("renders the localized 'Bypass' label", () => {
    expect(source).toContain(`t("chat.bypass.label")`);
  });

  it("paints the indicator dot with the success accent when on", () => {
    expect(source).toMatch(
      /\.bypass-dot\.on \{ background: var\(--accent-success, #16a34a\); \}/,
    );
  });
});

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const toolPermissionsPath = resolve(
  __dirname,
  "../components/settings/ToolPermissions.vue",
);
const toolPermissionsSrc = readFileSync(toolPermissionsPath, "utf8");

const settingsStatePath = resolve(
  __dirname,
  "../composables/useSettingsState.ts",
);
const settingsStateSrc = readFileSync(settingsStatePath, "utf8");

const settingsViewPath = resolve(__dirname, "../components/SettingsView.vue");
const settingsViewSrc = readFileSync(settingsViewPath, "utf8");

describe("Default chat mode settings", () => {
  it("imports CHAT_MODES + ChatMode into the panel", () => {
    expect(toolPermissionsSrc).toMatch(
      /import\s+\{\s*CHAT_MODES,\s*type\s+ChatMode\s*\}\s+from\s+["']\.\.\/\.\.\/types["']/,
    );
  });

  it("references the defaultChatMode i18n keys", () => {
    expect(toolPermissionsSrc).toContain(
      "settings.agentBehavior.defaultChatMode",
    );
    expect(toolPermissionsSrc).toContain(
      "settings.agentBehavior.defaultChatModeDesc",
    );
  });

  it("declares the new defaultChatMode props", () => {
    expect(toolPermissionsSrc).toMatch(/defaultChatMode:\s*ChatMode;/);
    expect(toolPermissionsSrc).toMatch(/defaultChatModeReady:\s*boolean;/);
    expect(toolPermissionsSrc).toMatch(/defaultChatModeBusy:\s*boolean;/);
  });

  it("emits setDefaultChatMode with a ChatMode payload", () => {
    expect(toolPermissionsSrc).toMatch(
      /setDefaultChatMode:\s*\[mode:\s*ChatMode\]/,
    );
    expect(toolPermissionsSrc).toMatch(
      /@update:model-value="emit\('setDefaultChatMode',\s*\$event as ChatMode\)"/,
    );
  });

  it("renders one BaseSegmented option per ChatMode entry", () => {
    expect(toolPermissionsSrc).toMatch(/const chatModeOptions = computed/);
    expect(toolPermissionsSrc).toMatch(/CHAT_MODES\.map\(/);
    expect(toolPermissionsSrc).toMatch(
      /:options="chatModeOptions"/,
    );
  });

  it("shows a placeholder strip until the value has loaded", () => {
    expect(toolPermissionsSrc).toMatch(/v-if="defaultChatModeReady"/);
    expect(toolPermissionsSrc).toMatch(
      /v-else class="perm-segmented-placeholder"/,
    );
  });
});

describe("Default chat mode composable wiring", () => {
  it("imports the chatMode service from the composable", () => {
    expect(settingsStateSrc).toMatch(
      /from\s+["']\.\.\/services\/chatMode["']/,
    );
    expect(settingsStateSrc).toMatch(
      /getDefaultChatMode as serviceGetDefaultChatMode/,
    );
    expect(settingsStateSrc).toMatch(
      /setDefaultChatMode as serviceSetDefaultChatMode/,
    );
  });

  it("loads the current value on mount", () => {
    expect(settingsStateSrc).toMatch(/async function loadDefaultChatMode\(\)/);
    expect(settingsStateSrc).toMatch(/await loadDefaultChatMode\(\);/);
  });

  it("falls back to 'implement' when the load fails", () => {
    expect(settingsStateSrc).toMatch(
      /defaultChatMode\.value = "implement";/,
    );
  });

  it("setter reverts state and surfaces an error notice on backend failure", () => {
    // Revert
    expect(settingsStateSrc).toMatch(
      /defaultChatMode\.value = previous;/,
    );
    // Notification with the same operation tag used elsewhere in the file
    expect(settingsStateSrc).toMatch(/operation:\s*"setDefaultChatMode"/);
  });

  it("re-syncs the chat store after a successful save", () => {
    expect(settingsStateSrc).toMatch(
      /useChatStore\(\)\.loadDefaultChatMode\(\)/,
    );
  });

  it("exposes the new state and setter from the composable return block", () => {
    expect(settingsStateSrc).toContain("defaultChatMode,");
    expect(settingsStateSrc).toContain("defaultChatModeReady,");
    expect(settingsStateSrc).toContain("defaultChatModeBusy,");
    expect(settingsStateSrc).toContain("loadDefaultChatMode,");
    expect(settingsStateSrc).toContain("setDefaultChatMode: setDefaultChatModeValue,");
  });
});

describe("SettingsView wires the default chat mode through", () => {
  it("destructures the new state and setter from useSettingsState", () => {
    expect(settingsViewSrc).toContain(
      "defaultChatMode, defaultChatModeReady, defaultChatModeBusy,",
    );
    expect(settingsViewSrc).toContain("setDefaultChatMode,");
    // The destructure block must end with `= useSettingsState(emit);` so we
    // know `setDefaultChatMode` is actually being pulled from the composable
    // (rather than declared as a free identifier somewhere else in the file).
    expect(settingsViewSrc).toMatch(
      /\}\s*=\s*useSettingsState\(emit\)/,
    );
  });

  it("forwards the prop + emit to ToolPermissions", () => {
    expect(settingsViewSrc).toContain(':default-chat-mode="defaultChatMode"');
    expect(settingsViewSrc).toContain(
      ':default-chat-mode-ready="defaultChatModeReady"',
    );
    expect(settingsViewSrc).toContain(
      ':default-chat-mode-busy="defaultChatModeBusy"',
    );
    expect(settingsViewSrc).toContain(
      '@set-default-chat-mode="setDefaultChatMode"',
    );
  });
});

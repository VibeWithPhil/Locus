import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

const chatModeServiceMocks = vi.hoisted(() => ({
  setChatMode: vi.fn().mockResolvedValue(undefined),
  setBypassPermissions: vi.fn().mockResolvedValue(undefined),
  getDefaultChatMode: vi.fn().mockResolvedValue("implement"),
  setDefaultChatMode: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../services/chatMode", () => chatModeServiceMocks);

// Heavy IPC-touching neighbors that pull in tauri-only modules. These tests
// only care about local state + service calls, so stub them out.
vi.mock("../services/session", () => ({
  loadSession: vi.fn(),
  getSessionUsage: vi.fn(),
  getTodos: vi.fn(),
}));
vi.mock("../services/undo", () => ({}));
vi.mock("../services/permissions", () => ({
  getToolPermissionMode: vi.fn().mockResolvedValue("auto"),
  saveToolPermissionMode: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../i18n", () => ({ t: (key: string) => key }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

import { useChatStore } from "../stores/chat";

describe("chat store mode + bypass actions", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    chatModeServiceMocks.setChatMode.mockReset().mockResolvedValue(undefined);
    chatModeServiceMocks.setBypassPermissions
      .mockReset()
      .mockResolvedValue(undefined);
    chatModeServiceMocks.getDefaultChatMode
      .mockReset()
      .mockResolvedValue("implement");
    chatModeServiceMocks.setDefaultChatMode
      .mockReset()
      .mockResolvedValue(undefined);
  });

  /** Marks a session id as active so the per-session refs (sessionChatMode,
   *  sessionBypassPermissions, messages) become writable for it. */
  function activateSession(
    store: ReturnType<typeof useChatStore>,
    sessionId: string,
    overrides: {
      chatMode?: "plan" | "research" | "implement" | "debug" | null;
      bypassPermissions?: boolean | null;
    } = {},
  ) {
    store.activeSessionId = sessionId;
    store.messages = [];
    store.sessionChatMode = overrides.chatMode ?? null;
    store.sessionBypassPermissions = overrides.bypassPermissions ?? null;
  }

  it("loadDefaultChatMode mirrors the backend value", async () => {
    chatModeServiceMocks.getDefaultChatMode.mockResolvedValueOnce("plan");
    const store = useChatStore();
    await store.loadDefaultChatMode();
    expect(store.defaultChatMode).toBe("plan");
  });

  it("loadDefaultChatMode falls back to 'implement' on backend failure", async () => {
    chatModeServiceMocks.getDefaultChatMode.mockRejectedValueOnce(
      new Error("boom"),
    );
    const store = useChatStore();
    await store.loadDefaultChatMode();
    expect(store.defaultChatMode).toBe("implement");
  });

  it("setSessionChatMode updates state, calls service, and appends a system_notice", async () => {
    const store = useChatStore();
    activateSession(store, "s1");
    await store.setSessionChatMode("s1", "plan");
    expect(chatModeServiceMocks.setChatMode).toHaveBeenCalledWith("s1", "plan");
    expect(store.sessionChatMode).toBe("plan");
    const last = store.messages.at(-1);
    expect(last?.role).toBe("system_notice");
    expect(last?.content).toBe("chat.mode.switched");
    expect(last?.noticeParams).toEqual({ mode: "plan" });
  });

  it("setSessionChatMode is a no-op when mode is unchanged", async () => {
    const store = useChatStore();
    activateSession(store, "s1", { chatMode: "plan" });
    await store.setSessionChatMode("s1", "plan");
    expect(chatModeServiceMocks.setChatMode).not.toHaveBeenCalled();
    expect(store.messages).toHaveLength(0);
  });

  it("setSessionBypassPermissions emits the matching on/off notice", async () => {
    const store = useChatStore();
    activateSession(store, "s1", { bypassPermissions: true });
    await store.setSessionBypassPermissions("s1", false);
    expect(store.sessionBypassPermissions).toBe(false);
    expect(store.messages.at(-1)?.content).toBe("chat.bypass.off");

    await store.setSessionBypassPermissions("s1", true);
    expect(store.sessionBypassPermissions).toBe(true);
    expect(store.messages.at(-1)?.content).toBe("chat.bypass.on");
  });

  it("setSessionChatMode reverts on backend failure", async () => {
    chatModeServiceMocks.setChatMode.mockRejectedValueOnce(new Error("boom"));
    const store = useChatStore();
    activateSession(store, "s1", { chatMode: "plan" });
    await expect(store.setSessionChatMode("s1", "research")).rejects.toThrow();
    expect(store.sessionChatMode).toBe("plan");
    expect(store.messages).toHaveLength(0);
  });

  it("setSessionBypassPermissions reverts on backend failure", async () => {
    chatModeServiceMocks.setBypassPermissions.mockRejectedValueOnce(
      new Error("boom"),
    );
    const store = useChatStore();
    activateSession(store, "s1", { bypassPermissions: false });
    await expect(
      store.setSessionBypassPermissions("s1", true),
    ).rejects.toThrow();
    expect(store.sessionBypassPermissions).toBe(false);
    expect(store.messages).toHaveLength(0);
  });

  it("setSessionChatMode for a non-active session only calls the backend", async () => {
    const store = useChatStore();
    activateSession(store, "s1", { chatMode: "implement" });
    await store.setSessionChatMode("other-session", "debug");
    expect(chatModeServiceMocks.setChatMode).toHaveBeenCalledWith(
      "other-session",
      "debug",
    );
    // Active session refs untouched.
    expect(store.sessionChatMode).toBe("implement");
    expect(store.messages).toHaveLength(0);
  });

  it("effectiveChatMode falls back to defaultChatMode when session has no override", async () => {
    chatModeServiceMocks.getDefaultChatMode.mockResolvedValueOnce("debug");
    const store = useChatStore();
    await store.loadDefaultChatMode();
    activateSession(store, "s1");
    expect(store.effectiveChatMode).toBe("debug");

    await store.setSessionChatMode("s1", "plan");
    expect(store.effectiveChatMode).toBe("plan");
  });
});

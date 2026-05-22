import { beforeEach, describe, expect, it, vi } from "vitest";

const ipcInvokeMock = vi.hoisted(() => vi.fn());

vi.mock("../services/ipc", () => ({
  ipcInvoke: ipcInvokeMock,
}));

import {
  getDefaultChatMode,
  setBypassPermissions,
  setChatMode,
  setDefaultChatMode,
} from "../services/chatMode";

describe("chatMode service", () => {
  beforeEach(() => {
    ipcInvokeMock.mockReset();
    ipcInvokeMock.mockResolvedValue(undefined);
  });

  it("forwards set_chat_mode with camelCase args", async () => {
    await setChatMode("session-123", "plan");
    expect(ipcInvokeMock).toHaveBeenCalledWith("set_chat_mode", {
      sessionId: "session-123",
      mode: "plan",
    });
  });

  it("forwards set_bypass_permissions with camelCase args", async () => {
    await setBypassPermissions("session-123", true);
    expect(ipcInvokeMock).toHaveBeenCalledWith("set_bypass_permissions", {
      sessionId: "session-123",
      enabled: true,
    });
  });

  it("forwards set_default_chat_mode", async () => {
    await setDefaultChatMode("debug");
    expect(ipcInvokeMock).toHaveBeenCalledWith("set_default_chat_mode", {
      mode: "debug",
    });
  });

  describe("getDefaultChatMode", () => {
    it("returns the backend value when it is a valid ChatMode", async () => {
      ipcInvokeMock.mockResolvedValueOnce("plan");
      await expect(getDefaultChatMode()).resolves.toBe("plan");
    });

    it("returns the backend value for every known mode", async () => {
      for (const mode of ["plan", "research", "implement", "debug"] as const) {
        ipcInvokeMock.mockResolvedValueOnce(mode);
        await expect(getDefaultChatMode()).resolves.toBe(mode);
      }
    });

    it("falls back to 'implement' on an unknown value", async () => {
      ipcInvokeMock.mockResolvedValueOnce("garbage");
      await expect(getDefaultChatMode()).resolves.toBe("implement");
    });

    it("falls back to 'implement' on an empty string", async () => {
      ipcInvokeMock.mockResolvedValueOnce("");
      await expect(getDefaultChatMode()).resolves.toBe("implement");
    });
  });
});

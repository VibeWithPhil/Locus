import { beforeEach, describe, expect, it, vi } from "vitest";

const ipcInvokeMock = vi.hoisted(() => vi.fn());

vi.mock("../services/ipc", () => ({
  ipcInvoke: ipcInvokeMock,
}));

import {
  getConsoleAutoFix,
  setConsoleAutoFix,
} from "../services/consoleAutoFix";

describe("consoleAutoFix service", () => {
  beforeEach(() => {
    ipcInvokeMock.mockReset();
    ipcInvokeMock.mockResolvedValue(undefined);
  });

  describe("getConsoleAutoFix", () => {
    it("returns the backend config when it has all three fields", async () => {
      ipcInvokeMock.mockResolvedValueOnce({
        errors_block_done: false,
        warnings_defer: true,
        max_attempts: 5,
      });
      await expect(getConsoleAutoFix()).resolves.toEqual({
        errors_block_done: false,
        warnings_defer: true,
        max_attempts: 5,
      });
    });

    it("falls back to defaults for missing fields", async () => {
      // Defensive: the backend's serde defaults will fill missing fields, but
      // if a future migration accidentally returns a partial shape we still
      // surface a usable config rather than poisoning the store.
      ipcInvokeMock.mockResolvedValueOnce({ warnings_defer: true });
      await expect(getConsoleAutoFix()).resolves.toEqual({
        errors_block_done: true,
        warnings_defer: true,
        max_attempts: 3,
      });
    });

    it("falls back to defaults for a non-object response", async () => {
      ipcInvokeMock.mockResolvedValueOnce("garbage");
      await expect(getConsoleAutoFix()).resolves.toEqual({
        errors_block_done: true,
        warnings_defer: false,
        max_attempts: 3,
      });
    });

    it("rejects non-finite max_attempts and uses the default", async () => {
      ipcInvokeMock.mockResolvedValueOnce({
        errors_block_done: true,
        warnings_defer: false,
        max_attempts: Number.NaN,
      });
      const cfg = await getConsoleAutoFix();
      expect(cfg.max_attempts).toBe(3);
    });
  });

  describe("setConsoleAutoFix", () => {
    it("forwards the config under a `config` arg", async () => {
      await setConsoleAutoFix({
        errors_block_done: false,
        warnings_defer: true,
        max_attempts: 7,
      });
      expect(ipcInvokeMock).toHaveBeenCalledWith("set_console_auto_fix", {
        config: {
          errors_block_done: false,
          warnings_defer: true,
          max_attempts: 7,
        },
      });
    });

    it("normalizes the input before sending it", async () => {
      await setConsoleAutoFix({
        errors_block_done: true,
        warnings_defer: false,
        // Caller passed a NaN — service should normalize to default before send.
        max_attempts: Number.NaN as unknown as number,
      });
      const call = ipcInvokeMock.mock.calls[0];
      expect((call[1] as { config: { max_attempts: number } }).config.max_attempts).toBe(3);
    });
  });
});

import { ipcInvoke } from "./ipc";
import { isChatMode, type ChatMode } from "../types";

export function setChatMode(sessionId: string, mode: ChatMode): Promise<void> {
  return ipcInvoke<void>("set_chat_mode", { sessionId, mode });
}

export function setBypassPermissions(
  sessionId: string,
  enabled: boolean,
): Promise<void> {
  return ipcInvoke<void>("set_bypass_permissions", { sessionId, enabled });
}

export async function getDefaultChatMode(): Promise<ChatMode> {
  const result = await ipcInvoke<string>("get_default_chat_mode");
  return isChatMode(result) ? result : "implement";
}

export function setDefaultChatMode(mode: ChatMode): Promise<void> {
  return ipcInvoke<void>("set_default_chat_mode", { mode });
}

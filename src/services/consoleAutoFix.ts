import { ipcInvoke } from "./ipc";

/**
 * Workspace-level policy controlling the agent's response to Unity console
 * activity at the session-end checkpoint. Field shapes mirror the Rust
 * `ConsoleAutoFixConfig` struct (serde camelCase rename via `#[serde(default)]`
 * on the Rust side keeps snake_case on disk but the JSON over IPC is the same
 * field names as below).
 */
export interface ConsoleAutoFixConfig {
  errors_block_done: boolean;
  warnings_defer: boolean;
  max_attempts: number;
}

const DEFAULT_CONFIG: ConsoleAutoFixConfig = {
  errors_block_done: true,
  warnings_defer: false,
  max_attempts: 3,
};

function normalizeConfig(input: unknown): ConsoleAutoFixConfig {
  if (!input || typeof input !== "object") return { ...DEFAULT_CONFIG };
  const obj = input as Record<string, unknown>;
  return {
    errors_block_done:
      typeof obj.errors_block_done === "boolean"
        ? obj.errors_block_done
        : DEFAULT_CONFIG.errors_block_done,
    warnings_defer:
      typeof obj.warnings_defer === "boolean"
        ? obj.warnings_defer
        : DEFAULT_CONFIG.warnings_defer,
    max_attempts:
      typeof obj.max_attempts === "number" && Number.isFinite(obj.max_attempts)
        ? obj.max_attempts
        : DEFAULT_CONFIG.max_attempts,
  };
}

export async function getConsoleAutoFix(): Promise<ConsoleAutoFixConfig> {
  const raw = await ipcInvoke<unknown>("get_console_auto_fix");
  return normalizeConfig(raw);
}

export async function setConsoleAutoFix(
  config: ConsoleAutoFixConfig,
): Promise<void> {
  await ipcInvoke<void>("set_console_auto_fix", {
    config: normalizeConfig(config),
  });
}

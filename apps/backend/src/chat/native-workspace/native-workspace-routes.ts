export const NATIVE_WORKSPACE_OPERATIONS = [
  "models-list",
  "conversations-list",
  "conversations-messages",
  "conversations-update",
  "conversations-delete",
  "projects-list",
  "projects-save",
  "projects-delete",
  "library-list",
  "library-get",
  "library-update",
  "library-delete",
  "scheduled-list",
  "scheduled-save",
  "scheduled-run",
  "scheduled-delete",
  "plugins-list",
  "plugins-enable",
  "plugins-disconnect",
  "preferences-get",
  "preferences-save",
  "memory-list",
  "memory-save",
  "memory-delete",
  "voice-transcribe",
  "chat-stop",
] as const;
export type NativeWorkspaceOperation =
  (typeof NATIVE_WORKSPACE_OPERATIONS)[number];

export function isNativeWorkspaceOperation(
  value: string,
): value is NativeWorkspaceOperation {
  return (NATIVE_WORKSPACE_OPERATIONS as readonly string[]).includes(value);
}

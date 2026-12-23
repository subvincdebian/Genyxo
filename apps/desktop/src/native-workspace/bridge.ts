import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  periods,
  readProfile,
  readUsage,
  readNameAccess,
  readNameWrite,
  validNameWrite,
  type Period,
} from "./account-data";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  readAccount,
  readCatalog,
  readEvent,
  readHistory,
  readTranscript,
  requestId,
  validRequest,
  type AccountAction,
  type ChatEvent,
  type Send,
} from "./contracts";
const commands = {
  status: "desktop_account_status",
  begin: "desktop_account_begin",
  cancel: "desktop_account_cancel",
  logout: "desktop_account_logout",
} as const;
function accepted(raw: unknown) {
  return (
    !!raw &&
    typeof raw === "object" &&
    Object.keys(raw).length === 1 &&
    (raw as { accepted?: unknown }).accepted === true
  );
}
export const nativeWorkspace = {
  async account(action: AccountAction) {
    if (!isTauri()) return null;
    const result = readAccount(await invoke<unknown>(commands[action]));
    if (!result) throw new Error("Invalid account status");
    return result;
  },
  async profile() {
    if (!isTauri()) throw new Error("Native Account profile unavailable");
    const result = readProfile(
      await invoke<unknown>("desktop_account_profile"),
    );
    if (!result) throw new Error("Invalid Account profile");
    return result;
  },
  async nameState() {
    if (!isTauri()) throw new Error("Native display name unavailable");
    const result = readNameAccess(
      await invoke<unknown>("desktop_account_name_state"),
    );
    if (!result) throw new Error("Invalid display name state");
    return result;
  },
  async saveName(name: string, expectedName: string | null) {
    if (!isTauri() || !validNameWrite(name, expectedName))
      throw new Error("Native display name unavailable");
    const result = readNameWrite(
      await invoke<unknown>("desktop_account_save_name", {
        request: { name, expectedName },
      }),
      name,
    );
    if (!result) throw new Error("Unconfirmed display name");
    return result;
  },
  async usage(period: Period) {
    if (!isTauri() || !periods.includes(period))
      throw new Error("Native Account Usage unavailable");
    const result = readUsage(
      await invoke<unknown>("desktop_account_usage", { period }),
      period,
    );
    if (!result) throw new Error("Invalid Account usage");
    return result;
  },
  async catalog() {
    const result = readCatalog(await invoke<unknown>("desktop_model_catalog"));
    if (!result) throw new Error("Invalid model catalog");
    return result;
  },
  async history() {
    const result = readHistory(
      await invoke<unknown>("desktop_recent_conversations"),
    );
    if (!result) throw new Error("Invalid history");
    return result;
  },
  async detail(publicId: string) {
    if (!isTauri() || !requestId(publicId))
      throw new Error("Native history unavailable");
    const data = readTranscript(
      await invoke<unknown>("desktop_conversation_detail", { publicId }),
      publicId,
    );
    if (!data) throw new Error("Invalid conversation preview");
    return data;
  },
  async listen(handle: (event: ChatEvent) => void) {
    if (!isTauri()) throw new Error("Native event source unavailable");
    return getCurrentWebviewWindow().listen<unknown>(
      "desktop:account-chat",
      ({ payload }) => {
        const result = readEvent(payload);
        if (result) handle(result);
      },
    );
  },
  async start(request: Send) {
    if (
      !validRequest(request) ||
      !accepted(await invoke<unknown>("desktop_chat_start", { request }))
    )
      throw new Error("Native chat unavailable");
  },
  async stop(clientRequestId: string) {
    return (
      requestId(clientRequestId) &&
      accepted(await invoke<unknown>("desktop_chat_stop", { clientRequestId }))
    );
  },
};

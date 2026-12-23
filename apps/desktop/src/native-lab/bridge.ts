import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  readAuth,
  readPacket,
  validPrompt,
  validRequestId,
  type LabRuntime,
} from "./contract";
const notEnabled = { state: "disabled", synthetic: true } as const;
function parseAuth(raw: unknown) {
  const result = readAuth(raw);
  if (!result) throw new Error("Invalid local lab status");
  return result;
}
// Imported only by the native-lab renderer mode. No URLs, credentials, general file IO or arbitrary IPC.
export const labRuntime: LabRuntime = {
  async status() {
    return isTauri()
      ? parseAuth(await invoke<unknown>("desktop_lab_auth_status"))
      : notEnabled;
  },
  async begin() {
    return parseAuth(await invoke<unknown>("desktop_lab_auth_begin"));
  },
  async logout() {
    return parseAuth(await invoke<unknown>("desktop_lab_auth_logout"));
  },
  async listen(handler) {
    if (!isTauri()) return Promise.reject(new Error("Native lab unavailable"));
    return getCurrentWebviewWindow().listen<unknown>(
      "lab-chat-event",
      ({ payload }) => {
        const packet = readPacket(payload);
        if (packet) handler(packet);
      },
    );
  },
  start(request) {
    if (!validRequestId(request.requestId) || !validPrompt(request.prompt))
      return Promise.reject(new Error("Invalid lab chat request"));
    return invoke<unknown>("lab_chat_start", {
      request: { requestId: request.requestId, prompt: request.prompt },
    });
  },
  async stop(requestId) {
    if (!validRequestId(requestId)) return false;
    return (await invoke<unknown>("lab_chat_stop", { requestId })) === true;
  },
};

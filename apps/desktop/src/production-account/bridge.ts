import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  officialDestination,
  readAccountStatus,
  readCatalog,
  type AccountAction,
  type OfficialDestination,
} from "./contract";
const accountCommands = {
  status: "desktop_account_status",
  begin: "desktop_account_begin",
  cancel: "desktop_account_cancel",
  logout: "desktop_account_logout",
} as const;
// Fixed commands and enum destination. The native code owns the actual HTTPS targets.
export const productionAccount = {
  async action(name: AccountAction) {
    if (!isTauri()) return null;
    const status = readAccountStatus(
      await invoke<unknown>(accountCommands[name]),
    );
    if (!status) throw new Error("Invalid native account status");
    return status;
  },
  async catalog() {
    if (!isTauri()) throw new Error("Native catalog unavailable");
    const catalog = readCatalog(await invoke<unknown>("desktop_model_catalog"));
    if (!catalog) throw new Error("Invalid native model catalog");
    return catalog;
  },
  async open(destination: OfficialDestination) {
    if (!isTauri() || !officialDestination(destination))
      throw new Error("Official browser handoff unavailable");
    await invoke<unknown>("desktop_open_official_web", { destination });
  },
};

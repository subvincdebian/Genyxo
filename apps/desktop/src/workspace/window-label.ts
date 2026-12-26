import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export const windowLabel = isTauri() ? getCurrentWindow().label : "main";

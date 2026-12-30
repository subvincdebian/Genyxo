import { createRoot } from "react-dom/client";
import {
  defaults,
  readPreferences,
  savePreferences,
} from "../../../src/p02/preferences";
import { CrashGuard } from "../../../src/workspace/Crash";
import { PreferencesProvider } from "../../../src/workspace/preferences-context";
import { TooltipLayer } from "../../../src/workspace/Tooltip";
import { FeedbackProvider } from "../../../src/workspace/ui";
import { Panel } from "./Panel";
import { SettingsPage } from "./SettingsPage";
import "../../../src/workspace/fonts.css";
import "../../../src/workspace/workspace.css";
import "../../../src/workspace/prose.css";
import "../../../src/workspace/composer.css";
import "../../../src/workspace/chat.css";
import "../../../src/workspace/settings/settings.css";
import "./panel.css";

const started = "genyxo.panel.started";
if (!localStorage.getItem(started)) {
  const { lang, sendKey } = readPreferences();
  savePreferences({ ...defaults, theme: "system" }, lang, sendKey);
  localStorage.setItem(started, "1");
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <CrashGuard>
        <FeedbackProvider>
          {location.search === "?settings" ? <SettingsPage /> : <Panel />}
          <TooltipLayer />
        </FeedbackProvider>
      </CrashGuard>
    </PreferencesProvider>,
  );

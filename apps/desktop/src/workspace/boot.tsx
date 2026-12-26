import { createRoot } from "react-dom/client";
import { windowLabel } from "./window-label";

const root = document.getElementById("root");
if (root)
  void (
    windowLabel === "pet"
      ? import("./pet/PetApp").then(({ PetApp }) => <PetApp />)
      : windowLabel === "quick"
        ? import("./quick/QuickApp").then(({ QuickApp }) => <QuickApp />)
        : import("./App").then(({ WorkspaceApp }) => <WorkspaceApp />)
  ).then((app) => createRoot(root).render(app));

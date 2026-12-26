import { createRoot } from "react-dom/client";
import { WorkspaceApp } from "./App";

const root = document.getElementById("root");
if (root) createRoot(root).render(<WorkspaceApp />);

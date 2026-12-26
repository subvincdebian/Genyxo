import { api } from "./api";
import type { Conversation } from "./contracts";
import { dropHandoff, leaveHandoff } from "./handoff";
import { windowLabel } from "./window-label";

export { windowLabel };
export const isMainWindow = windowLabel === "main";
export const otherWindow = isMainWindow ? "code-window" : "main";
export const showOtherWindow = () =>
  api.window(isMainWindow ? "new-code-window" : "main-window");

export async function openInOtherWindow(
  conversation: Pick<Conversation, "id" | "title" | "projectId">,
  code: boolean,
) {
  leaveHandoff({
    to: otherWindow,
    code,
    conversation: {
      id: conversation.id,
      title: conversation.title,
      projectId: conversation.projectId,
    },
    view: null,
    draft: "",
  });
  try {
    await showOtherWindow();
  } catch (error) {
    dropHandoff();
    throw error;
  }
}

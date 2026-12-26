import type { ModuleRef } from "@nestjs/core";
import type { ChatService } from "./chat.service";

export const CHAT_RUNTIME = Symbol("CHAT_RUNTIME");

// Resolve only after construction: the chat service also consumes these tools.
export function resolveChatRuntime(moduleRef: ModuleRef) {
  return moduleRef.get<
    Pick<ChatService, "completeText" | "processStreamingMessage">
  >(CHAT_RUNTIME, { strict: false });
}

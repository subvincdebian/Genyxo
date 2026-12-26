import { chats } from "./app-context";
import { HELPER } from "./chat-store";
import { onNotice } from "./notices";
import { petChannel, type PetNews } from "./pet-news";
import { windowLabel } from "./windows";

export function linkPet() {
  const channel = petChannel();
  const tell = (news: PetNews) => channel.postMessage(news);
  let busy = false;
  const look = () => {
    const now = chats.busy();
    if (now === busy) return;
    busy = now;
    tell({ kind: "busy", from: windowLabel, busy });
  };
  channel.onmessage = ({ data }: MessageEvent<PetNews>) => {
    if (data.kind === "hello") tell({ kind: "busy", from: windowLabel, busy });
  };
  chats.onEnd = (chat) => {
    if (chat.key.startsWith(HELPER)) return;
    tell({
      kind: "end",
      ok: chat.messages.at(-1)?.status !== "failed",
      seen: document.hasFocus(),
      id: chat.conversationId,
      title: chat.title,
    });
  };
  const leave = chats.subscribe(look);
  const quiet = onNotice((notice) => tell({ kind: "notice", notice }));
  look();
  return () => {
    tell({ kind: "busy", from: windowLabel, busy: false });
    chats.onEnd = () => {};
    leave();
    quiet();
    channel.close();
  };
}

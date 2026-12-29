import { ShareFrame } from "./share-frame";
import { ShareNotice } from "./share-text";

export default function SharedChatNotFound() {
  return (
    <ShareFrame>
      <ShareNotice kind="missing" />
    </ShareFrame>
  );
}

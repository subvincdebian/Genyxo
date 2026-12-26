import { useRef } from "react";
import { useAccountResource, type Preferences } from "../model/account";
import { send } from "../model/account-data";
import { useFeedback } from "./AccountFeedback";

export function usePreferences() {
  const source = useAccountResource<Preferences>("chat/workspace/preferences");
  const { report } = useFeedback();
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const save = (patch: Partial<Preferences>): Promise<boolean> => {
    source.change((data) => ({ ...data, ...patch }));
    const result = queue.current.then(() =>
      send<Preferences>("chat/workspace/preferences", "PATCH", patch).then(
        () => true,
        (error) => {
          report(error);
          source.reload();
          return false;
        },
      ),
    );
    queue.current = result;
    return result;
  };
  return { source, save };
}

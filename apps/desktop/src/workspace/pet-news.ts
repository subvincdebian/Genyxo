import type { RemoteNotice } from "./account-records";

export type PetNews =
  | Readonly<{ kind: "hello" }>
  | Readonly<{ kind: "busy"; from: string; busy: boolean }>
  | Readonly<{
      kind: "end";
      ok: boolean;
      seen: boolean;
      id: number | null;
      title: string;
    }>
  | Readonly<{ kind: "notice"; notice: RemoteNotice }>;
export const petChannel = () => new BroadcastChannel("genyxo:pet");

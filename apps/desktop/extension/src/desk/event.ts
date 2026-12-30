import { hear } from "./wire.ts";

export const listen = async <T>(
  name: string,
  handler: (event: Readonly<{ payload: T }>) => void,
) => hear(name, (payload) => handler({ payload: payload as T }));

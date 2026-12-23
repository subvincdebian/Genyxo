import { readNativeAccountAppOptions } from "./real-native-ingress";

/** Shared by the explicit approval UI and route registration. No implicit
 * history scope follows from login, environment toggles or a public catalogue. */
export function personalHistoryDriver(
  env: NodeJS.ProcessEnv,
): "mysql" | "postgres" | null {
  const url = env.DATABASE_URL;
  const pgUrl = !!url && /^postgres(?:ql)?:\/\//.test(url);
  const mysql = env.DB_TYPE === "mysql" && !pgUrl;
  const postgres =
    (env.DB_TYPE === "postgres" && (!url || pgUrl)) || (!env.DB_TYPE && pgUrl);
  return mysql ? "mysql" : postgres ? "postgres" : null;
}
export function personalHistoryEnabled(env: NodeJS.ProcessEnv): boolean {
  return (
    env.GENYXO_NATIVE_CONVERSATION_DETAIL === "1" &&
    personalHistoryDriver(env) !== null &&
    !!readNativeAccountAppOptions(env)
  );
}

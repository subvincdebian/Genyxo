import { readNativeAccountAppOptions } from "./real-native-ingress";

export function nativeProfileEnabled(env: NodeJS.ProcessEnv): boolean {
  return (
    env.GENYXO_NATIVE_PROFILE_USAGE === "1" &&
    !!readNativeAccountAppOptions(env)
  );
}

export function nativeDisplayNameEnabled(env: NodeJS.ProcessEnv): boolean {
  return (
    env.GENYXO_NATIVE_PROFILE_NAME_WRITE === "1" && nativeProfileEnabled(env)
  );
}

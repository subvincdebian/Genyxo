import { readNativeAccountAppOptions } from "./real-native-ingress";

export function nativeWorkspaceEnabled(env: NodeJS.ProcessEnv): boolean {
  return (
    env.GENYXO_NATIVE_WORKSPACE === "1" && !!readNativeAccountAppOptions(env)
  );
}

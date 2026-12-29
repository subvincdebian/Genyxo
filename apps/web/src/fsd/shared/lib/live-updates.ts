import { SOCKET_URL } from "@/shared/config";

const tell = (name: string, detail?: unknown) => document.dispatchEvent(new CustomEvent(name, { detail }));

export function connectLiveUpdates(): () => void {
  let token: string | null = null;
  try {
    token = localStorage.getItem("authToken");
  } catch {
    return () => undefined;
  }
  if (!token) return () => undefined;
  let closed = false;
  let release = () => undefined as void;
  void import("socket.io-client").then(
    ({ io }) => {
      if (closed) return;
      const socket = io(`${SOCKET_URL}/notifications`, {
        transports: ["websocket"],
        addTrailingSlash: false,
        withCredentials: true,
        auth: { token },
        reconnectionAttempts: 8,
        reconnectionDelayMax: 60_000,
      });
      let connected = false;
      socket.on("connect", () => {
        if (connected) tell("genyxo:notifications-resync");
        connected = true;
      });
      socket.on("new_notification", (notice: object) => tell("genyxo:notification", notice));
      socket.on("unread_count_update", ({ count }: { count: number }) => tell("genyxo:unread-count", { count }));
      release = () => void socket.disconnect();
    },
    () => undefined,
  );
  return () => {
    closed = true;
    release();
  };
}

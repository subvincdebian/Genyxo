import { useSyncExternalStore } from "react";
import { api } from "./api";
import { dropHandoff } from "./handoff";
import { noUpdate, type AppUpdate } from "./update-state";

const CHECK_EVERY = 30 * 60 * 1000;
const FIRST_CHECK = 5_000;

let current = noUpdate;
let started = false;
const listeners = new Set<() => void>();

function set(next: AppUpdate) {
  current = next;
  listeners.forEach((listener) => listener());
}

async function act(action: "status" | "check" | "download" | "restart") {
  const next = await api.update(action);
  set(next);
  return next;
}

const quietly = () => void act("check").catch(() => {});

function start() {
  if (started) return;
  started = true;
  void api
    .listenUpdate(set)
    .then(() => act("status"))
    .then(
      ({ state }) => {
        if (state === "disabled") return;
        if (state === "current") setTimeout(quietly, FIRST_CHECK);
        setInterval(
          () => current.state === "current" && quietly(),
          CHECK_EVERY,
        );
      },
      () => {},
    );
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const checkUpdate = () => act("check");
export const downloadUpdate = () => act("download");
export const restartToUpdate = () =>
  act("restart").then(
    (next) => {
      dropHandoff();
      return next;
    },
    (error: unknown) => {
      dropHandoff();
      throw error;
    },
  );
export const useUpdate = (): AppUpdate =>
  useSyncExternalStore(subscribe, () => current);

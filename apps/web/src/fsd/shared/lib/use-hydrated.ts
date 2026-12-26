"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const client = () => true;
const server = () => false;

// Keep server-rendered controls disabled until React can handle their events.
export function useHydrated() {
  return useSyncExternalStore(subscribe, client, server);
}

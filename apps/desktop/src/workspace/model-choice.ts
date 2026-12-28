import { useSyncExternalStore } from "react";

export const ROUTES = ["economy", "balanced", "quality"] as const;
export type Route = (typeof ROUTES)[number];

const ROUTE_KEY = "genyxo.desktop.route.v1";
const FAVOURITES_KEY = "genyxo.desktop.model-favourites.v1";
const LIMIT = 50;
const listeners = new Set<() => void>();

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export function readRoute(value: string | null): Route {
  return ROUTES.find((item) => item === value) ?? "balanced";
}

export function readFavourites(value: string | null): readonly string[] {
  try {
    const list: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(list)
      ? list.filter((item): item is string => typeof item === "string").slice(0, LIMIT)
      : [];
  } catch {
    return [];
  }
}

let route = readRoute(stored(ROUTE_KEY));
let favourites = readFavourites(stored(FAVOURITES_KEY));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const tell = () => listeners.forEach((listener) => listener());

function setRoute(value: Route) {
  route = value;
  keep(ROUTE_KEY, value);
  tell();
}

export function toggleFavourite(id: string) {
  favourites = favourites.includes(id)
    ? favourites.filter((item) => item !== id)
    : [...favourites, id].slice(-LIMIT);
  keep(FAVOURITES_KEY, JSON.stringify(favourites));
  tell();
}

export const useRoute = () =>
  [useSyncExternalStore(subscribe, () => route), setRoute] as const;
export const useFavourites = () =>
  useSyncExternalStore(subscribe, () => favourites);

export const routeFor = (model: string) =>
  model === "auto" && route !== "balanced" ? { routePreference: route } : {};

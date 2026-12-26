import { useSyncExternalStore } from "react";
import { getPetSettings, subscribePetSettings } from "@/shared/lib/pets";
import { api } from "./api";

export const petModelKey = "genyxo.desktop.pet-model.v1";
export const petScreenKey = "genyxo.desktop.pet-screen.v1";
export const usePetSettings = () =>
  useSyncExternalStore(subscribePetSettings, getPetSettings);
export const petModel = () => localStorage.getItem(petModelKey) ?? "auto";
export const savePetModel = (id: string) =>
  localStorage.setItem(petModelKey, id);
export const petOffersScreen = () =>
  localStorage.getItem(petScreenKey) !== "off";
export const savePetOffersScreen = (on: boolean) =>
  localStorage.setItem(petScreenKey, on ? "on" : "off");

export function keepPetShown() {
  let shown: boolean | null = null;
  const follow = () => {
    const { enabled } = getPetSettings();
    if (enabled === shown) return;
    if (!enabled && shown === null) {
      shown = false;
      return;
    }
    shown = enabled;
    api.showPet(enabled).catch(() => {
      shown = null;
    });
  };
  follow();
  return subscribePetSettings(follow);
}

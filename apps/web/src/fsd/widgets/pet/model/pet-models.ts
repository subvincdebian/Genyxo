"use client";
import { CHAT_MODELS, FAMILY_ORDER, chatModelIcon } from "@/entities/chat-model";

/**
 * Models the pet can answer with. The list mirrors the main composer's picker;
 * the pet keeps its own choice so switching here never changes the open chat.
 */
export type PetModelKind = "chat" | "image" | "video";
export type PetModel = {
  value: string;
  label: string;
  provider: string;
  kind: PetModelKind;
  credits?: number;
};

const PICTURE_MODELS = ["nim/black-forest-labs/flux.1-schnell", "cf/black-forest-labs/flux-2-dev", "cf/leonardo/lucid-origin"];

export const PET_MODELS: PetModel[] = CHAT_MODELS.filter(
  ({ id, mode }) => mode === "chat" || PICTURE_MODELS.includes(id),
).map(({ id, label, provider, mode, credits }) => ({
  value: id,
  label,
  provider,
  kind: mode,
  credits: mode === "image" ? 0 : credits,
}));
export const PROVIDER_ORDER = ["Auto", ...FAMILY_ORDER];
const DEFAULT_PET_MODEL = "google/gemini-3.5-flash-lite";
export const IMAGE_MODEL = "nim/black-forest-labs/flux.1-schnell";
export const VIDEO_MODEL = "kling-video";

export const findPetModel = (value: string) =>
  PET_MODELS.find((model) => model.value === value) ||
  PET_MODELS.find((model) => model.value === DEFAULT_PET_MODEL)!;

export const modelIcon = chatModelIcon;

const MODEL_KEY = "genyxo.pet.model";
const FAVORITES_KEY = "genyxo:model-favorites";
const listeners = new Set<() => void>();
let cached: string | null = null;

export function getPetModel() {
  if (cached) return cached;
  try {
    const stored = localStorage.getItem(MODEL_KEY);
    cached = stored && PET_MODELS.some((model) => model.value === stored) ? stored : DEFAULT_PET_MODEL;
  } catch {
    cached = DEFAULT_PET_MODEL;
  }
  return cached;
}
export const getServerPetModel = () => DEFAULT_PET_MODEL;
export function setPetModel(value: string) {
  cached = findPetModel(value).value;
  try {
    localStorage.setItem(MODEL_KEY, cached);
  } catch {
    /* kept for this page only */
  }
  listeners.forEach((listener) => listener());
}
export function subscribePetModel(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Favourites are shared with the main model picker. */
export function readFavorites(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
    return Array.isArray(list) ? list.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}
export function toggleFavorite(value: string) {
  const list = readFavorites();
  const next = list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
  } catch {
    /* favourites are a convenience */
  }
  return next;
}

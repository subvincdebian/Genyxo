import { CHAT_MODELS, type ChatModelOption } from "@/entities/chat-model";
import { CREDIT_PACKS } from "@/entities/credit-pack/model/packs";

export interface PublicModel extends ChatModelOption {
  readonly slug: string;
  readonly cost: number;
}

const slugOf = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const PUBLIC_MODELS: readonly PublicModel[] = CHAT_MODELS.filter(
  (model) => model.id !== "auto",
).map((model) => ({ ...model, slug: slugOf(model.label), cost: model.credits ?? 0 }));

export const SMALLEST_PACK = CREDIT_PACKS.reduce((least, pack) =>
  pack.credits < least.credits ? pack : least,
);

export function findPublicModel(slug: string): PublicModel | undefined {
  return PUBLIC_MODELS.find((model) => model.slug === slug);
}

export function modelsByProvider(
  models: readonly PublicModel[],
): readonly (readonly [string, readonly PublicModel[]])[] {
  return [...Map.groupBy(models, (model) => model.provider)];
}

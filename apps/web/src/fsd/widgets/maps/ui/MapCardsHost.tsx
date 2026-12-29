import type { MapCardData } from "../model/maps";
import { MapAnswerCard } from "./MapAnswerCard";
import { NavigationOverlay } from "./NavigationOverlay";
import { VoiceMapPeek } from "./VoiceMapPeek";

function isMapCard(data: unknown): data is MapCardData {
  if (!data || typeof data !== "object") return false;
  const card = data as { type?: unknown; places?: unknown; route?: unknown };
  return (card.type === "places" && Array.isArray(card.places)) || (card.type === "route" && Boolean(card.route));
}

export function mapAnswer(data: unknown) {
  return isMapCard(data) ? <div className="gx-map-card-slot"><MapAnswerCard data={data} /></div> : null;
}

export function MapCardsHost() {
  return <><NavigationOverlay /><VoiceMapPeek /></>;
}

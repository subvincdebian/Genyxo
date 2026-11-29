"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { PetVoice } from "@/widgets/pet";
import { hasPetArrival } from "@/widgets/pet/model/pet-transition";

// The pet (with its Markdown renderer and sanitiser) is not needed for the
// first paint of any page, so it loads in its own chunk once the browser is
// idle, or at once when the page continues a pet hand-off animation.
const PetCompanion = dynamic(() => import("@/widgets/pet").then((pet) => pet.PetCompanion), { ssr: false });

// The pet shares the chat's voice call; loaded only when the pet needs it.
const loadVoice = (): Promise<PetVoice> =>
  import("@/widgets/chat/model/voice-session").then((voice) => ({
    getVoiceSnapshot: voice.getVoiceSnapshot,
    subscribeVoice: voice.subscribeVoice,
    startVoice: voice.startVoice,
    stopVoice: voice.stopVoice,
  }));

export function PetHost() {
  // A pet hand-off in progress shows the pet at once (client-only: ssr is off).
  const [ready, setReady] = useState(() => typeof window !== "undefined" && hasPetArrival());
  useEffect(() => {
    if (ready) return;
    const idle = "requestIdleCallback" in window;
    const show = () => setReady(true);
    const id = idle ? window.requestIdleCallback(show, { timeout: 2000 }) : window.setTimeout(show, 1200);
    return () => { if (idle) window.cancelIdleCallback(id); else window.clearTimeout(id); };
  }, [ready]);
  return ready ? <PetCompanion loadVoice={loadVoice} /> : null;
}

"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AutoRoutePreview } from "./AutoRoutePreview";
import { interceptMessageLinks } from "./message-links";
import { KnowledgeViewer, decorateKnowledgeLinks, type KnowledgeTarget } from "./KnowledgeViewer";
import "./intelligence.css";

/**
 * The live route preview above the composer, and links to messages and
 * knowledge inside answers.
 */
export function IntelligenceHost() {
  const [previewSlot, setPreviewSlot] = useState<HTMLElement | null>(null);

  const [knowledge, setKnowledge] = useState<KnowledgeTarget | null>(null);
  // Links to messages in other chats (from chat search) open in place, and
  // knowledge citations show the cited passage.
  useEffect(
    () => interceptMessageLinks((anchor, sourceId, chunkId) => setKnowledge({ anchor, sourceId, chunkId })),
    [],
  );
  useEffect(() => {
    const box = () => document.getElementById("chatBox");
    let frame = 0;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const root = box();
        if (root) decorateKnowledgeLinks(root);
      });
    };
    const observer = new MutationObserver(run);
    observer.observe(document.body, { childList: true, subtree: true });
    run();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  // The preview floats over the top edge of the composer.
  useEffect(() => {
    let slot: HTMLElement | null = null;
    const attach = () => {
      const wrapper = document.querySelector<HTMLElement>("#chatForm")?.parentElement;
      if (!wrapper || slot?.parentElement === wrapper) return;
      slot?.remove();
      slot = document.createElement("div");
      slot.className = "gx-ai-preview-slot";
      wrapper.prepend(slot);
      setPreviewSlot(slot);
    };
    attach();
    const timer = window.setInterval(attach, 1500);
    return () => {
      window.clearInterval(timer);
      slot?.remove();
    };
  }, []);

  return (
    <>
      {previewSlot ? createPortal(<AutoRoutePreview />, previewSlot) : null}
      <KnowledgeViewer target={knowledge} onClose={() => setKnowledge(null)} />
    </>
  );
}

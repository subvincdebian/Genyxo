"use client";
import { useEffect } from "react";

const MAX_HEIGHT = 144;
const MIN_THUMB = 24;

const composerField = () => document.getElementById("userInput") as HTMLTextAreaElement | null;

export function useComposerSize(text: string) {
  useEffect(() => {
    composerField()?.dispatchEvent(new Event("genyxo:composer-value"));
  }, [text]);

  useEffect(() => {
    const input = composerField();
    const wrapper = input?.closest<HTMLElement>(".textarea-wrapper");
    const track = wrapper?.querySelector<HTMLElement>(".composer-scrollbar");
    const thumb = track?.querySelector<HTMLElement>(".composer-scrollbar-thumb");
    const form = input?.form;
    if (!input || !wrapper || !track || !thumb || !form) return;
    let grab: number | null = null;

    const drawThumb = () => {
      const overflowing = input.scrollHeight > input.clientHeight + 1;
      wrapper.classList.toggle("is-scrollable", overflowing);
      if (!overflowing) return;
      const height = Math.max(MIN_THUMB, (track.clientHeight * input.clientHeight) / input.scrollHeight);
      const travel = Math.max(0, track.clientHeight - height);
      thumb.style.height = `${height}px`;
      thumb.style.transform = `translateY(${(travel * input.scrollTop) / Math.max(1, input.scrollHeight - input.clientHeight)}px)`;
    };
    const fit = () => {
      const expanded = form.classList.contains("is-expanded");
      const room = parseFloat(form.style.getPropertyValue("--gx-expanded-h"));
      const max = expanded ? Math.max(MAX_HEIGHT, room || window.innerHeight * 0.5) : MAX_HEIGHT;
      const previous = input.style.height;
      input.style.height = "auto";
      const next = `${expanded ? max : Math.min(input.scrollHeight, max)}px`;
      input.style.height = previous;
      void input.offsetHeight;
      input.style.height = next;
      drawThumb();
    };
    const scrollTo = (event: PointerEvent) => {
      const bounds = track.getBoundingClientRect();
      const travel = bounds.height - thumb.getBoundingClientRect().height;
      if (travel <= 0 || grab === null) return;
      const top = Math.max(0, Math.min(travel, event.clientY - bounds.top - grab));
      input.scrollTop = (top / travel) * (input.scrollHeight - input.clientHeight);
    };
    const press = (event: PointerEvent) => {
      if (!wrapper.classList.contains("is-scrollable")) return;
      event.preventDefault();
      const bounds = thumb.getBoundingClientRect();
      grab = event.target === thumb ? event.clientY - bounds.top : bounds.height / 2;
      track.setPointerCapture(event.pointerId);
      scrollTo(event);
    };
    const release = () => {
      grab = null;
    };
    fit();
    input.addEventListener("input", fit);
    input.addEventListener("genyxo:composer-value", fit);
    input.addEventListener("scroll", drawThumb, { passive: true });
    input.addEventListener("transitionend", drawThumb);
    track.addEventListener("pointerdown", press);
    track.addEventListener("pointermove", scrollTo);
    track.addEventListener("lostpointercapture", release);
    return () => {
      input.removeEventListener("input", fit);
      input.removeEventListener("genyxo:composer-value", fit);
      input.removeEventListener("scroll", drawThumb);
      input.removeEventListener("transitionend", drawThumb);
      track.removeEventListener("pointerdown", press);
      track.removeEventListener("pointermove", scrollTo);
      track.removeEventListener("lostpointercapture", release);
    };
  }, []);
}

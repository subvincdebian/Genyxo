import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { encode } from "./attachments";

const format = "audio/webm;codecs=opus";
const longest = 120_000;

export function useDictation({
  onText,
  onError,
}: {
  onText: (text: string) => void;
  onError: (reason: unknown) => void;
}) {
  const [state, setState] = useState<
    "idle" | "starting" | "recording" | "working"
  >("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const callbacks = useRef({ onText, onError });
  useEffect(() => {
    callbacks.current = { onText, onError };
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
  }, []);

  async function start() {
    setState("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (!alive.current) return;
      setState("idle");
      callbacks.current.onError("denied");
      return;
    }
    const release = () => stream.getTracks().forEach((track) => track.stop());
    if (!alive.current) {
      release();
      return;
    }
    const chunks: Blob[] = [];
    const current = new MediaRecorder(stream, {
      mimeType: format,
      audioBitsPerSecond: 32_000,
    });
    recorder.current = current;
    current.ondataavailable = (event) => chunks.push(event.data);
    current.onstop = () => {
      release();
      clearTimeout(timer.current);
      if (alive.current) void finish(chunks);
    };
    current.start();
    timer.current = setTimeout(() => current.stop(), longest);
    setState("recording");
  }

  async function finish(chunks: readonly Blob[]) {
    setState("working");
    try {
      const audio = await new Blob([...chunks]).arrayBuffer();
      const text = await api.transcribe(encode(new Uint8Array(audio)), format);
      if (!alive.current) return;
      if (text) callbacks.current.onText(text);
      else callbacks.current.onError("empty");
    } catch (error) {
      if (alive.current) callbacks.current.onError(error);
    } finally {
      if (alive.current) setState("idle");
    }
  }

  return {
    state,
    available:
      typeof MediaRecorder !== "undefined" &&
      MediaRecorder.isTypeSupported(format),
    toggle: () => {
      if (state === "recording") recorder.current?.stop();
      else if (state === "idle") void start();
    },
  };
}

// Reading an answer aloud, sentence by sentence, with the sentence being read
// (and its current word) highlighted in place. Speaking one sentence at a
// time also avoids browsers cutting long utterances off.

const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, td, th, dt, dd, figcaption, blockquote";
/** Not read: code, formulas, cards and controls. */
const SKIP = "pre, figcaption, section[data-state], .katex, [data-tex], .gx-math-block, .gx-math-inline, .gx-rich-slot, button, svg, [aria-hidden='true'], script, style";

type Point = { node: Text; offset: number };
export type Sentence = { text: string; range: Range; block: Element; at: (index: number) => Point };

/** The language an answer is written in, from its letters (falls back to the page's). */
export function detectLanguage(text: string): string {
  const sample = text.slice(0, 4000);
  const cyrillic = (sample.match(/[Ѐ-ӿ]/g) || []).length;
  const latin = (sample.match(/[a-z]/gi) || []).length;
  if (cyrillic > latin) return /[іїєґ]/i.test(sample) ? "uk" : "ru";
  if (/[äöüß]/i.test(sample) && /\b(der|die|und|ist|nicht)\b/i.test(sample)) return "de";
  if (/[ñ¿¡]/i.test(sample) || /\b(el|los|las|que|para|una)\b.*\b(es|está|son)\b/i.test(sample)) return "es";
  if (/[çœ]|\b(le|les|des|est|une|pour)\b.*\b(et|dans)\b/i.test(sample)) return "fr";
  if (typeof document === "undefined") return "en";
  return (document.documentElement.lang || navigator.language || "en").split("-")[0];
}

/** The sentences of an answer, each as a range over its text. */
export function collectSentences(root: Element, language: string): Sentence[] {
  const sentences: Sentence[] = [];
  const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(language, { granularity: "sentence" }) : null;
  const blocks = [...root.querySelectorAll(BLOCKS)].filter((block) => !block.closest(SKIP) && !block.querySelector(BLOCKS));
  for (const block of blocks) {
    const nodes: { node: Text; start: number }[] = [];
    let text = "";
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (node.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      nodes.push({ node, start: text.length });
      text += node.data;
    }
    if (!text.trim()) continue;
    const at = (index: number): Point => {
      let found = nodes[0];
      for (const item of nodes) if (item.start <= index) found = item;
      return { node: found.node, offset: Math.min(found.node.data.length, index - found.start) };
    };
    const parts = segmenter ? [...segmenter.segment(text)].map((part) => ({ start: part.index, value: part.segment })) : [{ start: 0, value: text }];
    for (const part of parts) {
      const lead = part.value.length - part.value.trimStart().length;
      const value = part.value.trim();
      if (!/[\p{L}\p{N}]/u.test(value)) continue;
      const start = part.start + lead;
      const end = start + value.length;
      const range = document.createRange();
      const from = at(start);
      const to = at(end);
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      sentences.push({ text: value, range, block, at: (index) => at(start + index) });
    }
  }
  return sentences;
}

const highlights = () => (typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Map<string, unknown> }).highlights : null);
const HighlightClass = () => (typeof window !== "undefined" ? (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight : undefined);

function mark(name: string, range: Range | null) {
  const registry = highlights();
  const Highlight = HighlightClass();
  if (!registry || !Highlight) return;
  if (range) registry.set(name, new Highlight(range));
  else registry.delete(name);
}

/** The voice that reads this language best: natural and local voices first. */
function pickVoice(language: string) {
  const voices = window.speechSynthesis?.getVoices() || [];
  const matching = voices.filter((voice) => voice.lang.toLowerCase().startsWith(language.toLowerCase()));
  const score = (voice: SpeechSynthesisVoice) =>
    (/natural|neural|premium|enhanced/i.test(voice.name) ? 4 : 0) + (/google|microsoft|apple|siri/i.test(voice.name) ? 2 : 0) + (voice.localService ? 1 : 0) + (voice.default ? 0.5 : 0);
  return matching.sort((a, b) => score(b) - score(a))[0] || null;
}

export type SpeakerState = { playing: boolean; index: number; count: number };

/**
 * Reads sentences aloud in order. Pausing stops after the current word and
 * resumes from the start of that sentence, which works the same in every browser.
 */
export class Speaker {
  private index = 0;
  private playing = false;
  private run = 0;
  rate = 1;

  constructor(
    private sentences: Sentence[],
    private language: string,
    private onChange: (state: SpeakerState) => void,
    private scrollRoot?: Element | null,
  ) {}

  static supported() {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function";
  }

  get state(): SpeakerState {
    return { playing: this.playing, index: this.index, count: this.sentences.length };
  }

  play(from = this.index) {
    if (!this.sentences.length || !Speaker.supported()) return;
    this.index = Math.max(0, Math.min(from, this.sentences.length - 1));
    this.playing = true;
    window.speechSynthesis.cancel();
    this.speak(++this.run);
  }

  pause() {
    this.playing = false;
    this.run++;
    window.speechSynthesis?.cancel();
    mark("gx-reading-word", null);
    this.onChange(this.state);
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  step(by: number) {
    const next = Math.max(0, Math.min(this.index + by, this.sentences.length - 1));
    if (this.playing) this.play(next);
    else {
      this.index = next;
      this.show(this.sentences[next]);
      this.onChange(this.state);
    }
  }

  setRate(rate: number) {
    this.rate = rate;
    if (this.playing) this.play(this.index);
  }

  /** The sentence at a point on screen (to start reading from where the user clicks). */
  indexAt(x: number, y: number) {
    const position =
      (document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }).caretPositionFromPoint?.(x, y) ||
      (() => {
        const range = document.caretRangeFromPoint?.(x, y);
        return range ? { offsetNode: range.startContainer, offset: range.startOffset } : null;
      })();
    if (!position) return -1;
    return this.sentences.findIndex((sentence) => {
      try {
        return sentence.range.isPointInRange(position.offsetNode, position.offset);
      } catch {
        return false;
      }
    });
  }

  stop() {
    this.playing = false;
    this.run++;
    window.speechSynthesis?.cancel();
    mark("gx-reading", null);
    mark("gx-reading-word", null);
    this.onChange(this.state);
  }

  private show(sentence: Sentence) {
    mark("gx-reading", sentence.range);
    const box = sentence.range.getBoundingClientRect();
    const view = this.scrollRoot?.getBoundingClientRect() || { top: 0, bottom: window.innerHeight };
    if (box.top < view.top + 60 || box.bottom > view.bottom - 120) sentence.block.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  private speak(run: number) {
    const sentence = this.sentences[this.index];
    if (!sentence) return this.stop();
    this.show(sentence);
    this.onChange(this.state);
    const utterance = new SpeechSynthesisUtterance(sentence.text);
    utterance.lang = this.language;
    utterance.rate = this.rate;
    const voice = pickVoice(this.language);
    if (voice) utterance.voice = voice;
    utterance.onboundary = (event) => {
      if (run !== this.run || event.name !== "word") return;
      const length = event.charLength || /^[\p{L}\p{N}'’-]+/u.exec(sentence.text.slice(event.charIndex))?.[0].length || 0;
      if (!length) return;
      const from = sentence.at(event.charIndex);
      const to = sentence.at(event.charIndex + length);
      const range = document.createRange();
      try {
        range.setStart(from.node, from.offset);
        range.setEnd(to.node, to.offset);
        mark("gx-reading-word", range);
      } catch {
        /* A boundary outside the sentence's text. */
      }
    };
    utterance.onend = () => {
      if (run !== this.run) return;
      mark("gx-reading-word", null);
      if (this.index >= this.sentences.length - 1) {
        this.index = 0;
        this.stop();
        return;
      }
      this.index++;
      this.speak(run);
    };
    utterance.onerror = (event) => {
      if (run !== this.run || event.error === "interrupted" || event.error === "canceled") return;
      this.stop();
    };
    window.speechSynthesis.speak(utterance);
  }
}

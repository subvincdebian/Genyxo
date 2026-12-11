"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useRef, useState, type SyntheticEvent } from "react";
import { useLanguage } from "@/shared/i18n";
import { track } from "@/shared/lib/funnel";
import { useHomeMotion } from "../model/use-home-motion";
import { HomeArrow } from "./HomeArrow";
import { HomeModelMarquee } from "./HomeModelMarquee";
import { LazyWorkspaceDemo } from "./LazyWorkspaceDemo";

const chapters = [
  { id: "model", position: "one", index: "01 / 04", title: "landing.about_step_1_title", body: "landing.about_step_1_body" },
  { id: "composer", position: "two", index: "02 / 04", title: "landing.about_step_2_title", body: "landing.about_step_2_body" },
  { id: "voice", position: "three", index: "03 / 04", title: "landing.story_voice_title", body: "landing.story_voice_body" },
  { id: "plugins", position: "four", index: "04 / 04", title: "landing.story_plugins_title", body: "landing.story_plugins_body" },
];

export function HomeHome({}: { dispatch: (name: string, event: SyntheticEvent<Element>) => unknown; ready: boolean }) {
  const { t } = useLanguage();
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  // Where the chapters are stacked under the preview (phones, reduced motion)
  // they are buttons: a tap brings the preview into view and plays that scene.
  const play = (chapter: string) => {
    const frame = root.current?.querySelector<HTMLElement>(".gx-workspace-frame");
    if (!frame) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    frame.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
    // A smooth scroll can be cut short (a layout shift, a busy phone): if the
    // preview is still off screen once it should have arrived, jump there.
    if (!still) window.setTimeout(() => {
      const box = frame.getBoundingClientRect();
      if (box.bottom < 0 || box.top > window.innerHeight) frame.scrollIntoView({ behavior: "auto", block: "center" });
    }, 900);
    setPlaying(chapter);
    track("cta_click", "chapter_play");
    // The preview mounts lazily; on a phone it may only start as it scrolls in.
    // Until it listens, the chapter waits on the frame and plays once it does.
    window.setTimeout(() => {
      if (frame.dataset.gxdReady) frame.dispatchEvent(new CustomEvent("gxdemo:step", { detail: chapter }));
      else frame.dataset.gxdPending = chapter;
    }, still ? 0 : 450);
  };
  useHomeMotion(root, canvas);
  return <section ref={root} className="gx-hero" id="home">
    <div className="gx-atmosphere" aria-hidden="true"><div className="gx-light-stage"><div className="gx-light gx-light-a"/><div className="gx-light gx-light-b"/><div className="gx-light gx-light-c"/></div></div>
    <canvas ref={canvas} className="gx-code-field" aria-hidden="true"/>
    <div className="gx-hero-copy">
      <SafeImage className="gx-brain" src="/images/logo.svg" width="64" height="64" alt="Genyxo"/>
      <p className="gx-eyebrow">{t("landing.eyebrow")}</p>
      <h1><span className="gx-title-line"><span>{t("landing.title")}</span></span><span className="gx-title-line"><span>{t("landing.title_end")}</span></span></h1>
      <p className="gx-intro">{t("landing.intro")}</p>
      <div className="gx-actions"><a className="gx-button" href="/chat">{t("landing.open_chat")} <HomeArrow /></a><a className="gx-button gx-button-soft" href="#products">{t("landing.credits")} <HomeArrow direction="down" /></a></div>
    </div>
    <HomeModelMarquee />
    <div className="gx-workspace-scene" id="workspace">
      <div className="gx-workspace-sticky">
        <div className="gx-scene-heading"><h2 className="gx-eyebrow">{t("landing.workspace")}</h2><span className="gx-scroll-cue">{t("landing.scroll")} <HomeArrow direction="down" /></span></div>
        <div className="gx-scene-stage">
          {chapters.map(chapter => <button type="button" key={chapter.id} className={`gx-story-card gx-story-${chapter.position}${playing === chapter.id ? " is-playing" : ""}`}
            data-chapter={chapter.id} aria-pressed={playing === chapter.id} onClick={() => play(chapter.id)}>
            <span className="gx-story-index">{chapter.index}</span>
            <h3>{t(chapter.title)}</h3>
            <p>{t(chapter.body)}</p>
            <span className="gx-story-play" aria-hidden="true"><span className="gx-story-play-dot" />{t("landing.story_play", "Show me")}</span>
          </button>)}
          <div className="gx-workspace-frame" role="region" aria-label={t("landing.preview_alt")}>
            <div className="gx-window-bar">
              <span className="gx-window-dots" aria-hidden="true">● ● ●</span>
              <span className="gx-window-meta">genyxo / workspace</span>
              <a className="gx-window-open" href="/chat"><span>{t("landing.open_chat")}</span><HomeArrow /></a>
            </div>
            <div className="gx-workspace-capture"><LazyWorkspaceDemo /></div>
          </div>
        </div>
      </div>
    </div>
    <div className="gx-product-statement"><span className="gx-eyebrow">{t("landing.statement_label")}</span><h2>{t("landing.statement")}</h2><p className="gx-statement-detail">{t("landing.about_step_3_body")}</p></div>
  </section>;
}

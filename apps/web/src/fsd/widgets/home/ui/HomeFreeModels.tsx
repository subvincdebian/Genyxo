"use client";
import { SafeImage } from "@/shared/ui/SafeImage";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useLanguage } from "@/shared/i18n";
import { HomeArrow } from "./HomeArrow";
import { freeChatModels, freeImageModels, type FreeModel } from "../model/compare-script";

// "What's free": the free part of the catalog as a tilted 3D wall of model
// chips drifting in opposite directions, with a counter that runs up once.

const all = [...freeChatModels, ...freeImageModels];
const rows: FreeModel[][] = [all.filter((_, i) => i % 3 === 0), all.filter((_, i) => i % 3 === 1), all.filter((_, i) => i % 3 === 2)];

function Chip({ model }: { model: FreeModel }) {
  return <span className="gx-free-chip">
    <SafeImage src={model.logo} width="20" height="20" style={{ width: 20, height: 20 }} className={model.mono ? "is-mono" : ""} alt="" loading="lazy" />
    <span>{model.name}</span><b>0 cr</b>
  </span>;
}

export function HomeFreeModels() {
  const { t } = useLanguage();
  const section = useRef<HTMLElement>(null);
  const [count, setCount] = useState(0);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      observer.disconnect();
      setSeen(true);
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setCount(all.length); return; }
      const begin = performance.now(), length = 1400;
      const tick = (time: number) => {
        const p = Math.min(1, (time - begin) / length);
        setCount(Math.round(all.length * (1 - Math.pow(1 - p, 3))));
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, { threshold: .35 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fill = (text: string) => text.replace("{chat}", String(freeChatModels.length)).replace("{image}", String(freeImageModels.length));
  return <section ref={section} className={`gx-free${seen ? " is-seen" : ""}`} id="free" aria-labelledby="gx-free-title">
    <div className="gx-free-wall" aria-hidden="true">
      <div className="gx-free-plane">
        {rows.map((row, index) => <div className="gx-free-row" key={index} style={{ "--dir": index % 2 ? -1 : 1, "--speed": `${48 + index * 9}s` } as CSSProperties}>
          <div className="gx-free-track">{[...row, ...row].map((model, i) => <Chip key={`${model.name}-${i}`} model={model} />)}</div>
        </div>)}
      </div>
    </div>
    <div className="gx-free-copy">
      <p className="gx-eyebrow">{t("landing.free_label", "Free to start")}</p>
      <div className="gx-free-count"><strong>{count}</strong><span>{t("landing.free_count", "free models")}</span></div>
      <h2 id="gx-free-title">{t("landing.free_title", "Most of the catalog costs nothing.")}</h2>
      <p className="gx-free-body">{fill(t("landing.free_body", "{chat} chat models and {image} image models answer for 0 credits per message. Credits are only spent on models that are not free."))}</p>
      <dl className="gx-free-stats">
        <div><dt>{freeChatModels.length}</dt><dd>{t("landing.free_chat", "chat models")}</dd></div>
        <div><dt>{freeImageModels.length}</dt><dd>{t("landing.free_image", "image models")}</dd></div>
        <div><dt>0</dt><dd>{t("landing.free_zero", "credits per message")}</dd></div>
      </dl>
      <div className="gx-free-actions">
        <a className="gx-button" href="/chat">{t("landing.free_cta", "Start free")} <HomeArrow /></a>
        <p>{t("landing.free_note", "Providers' fair-use limits may apply.")}</p>
      </div>
    </div>
  </section>;
}

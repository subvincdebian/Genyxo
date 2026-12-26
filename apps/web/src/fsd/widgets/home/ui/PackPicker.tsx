"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import { prefersReducedMotion } from "@/shared/lib/motion";
import { bindGestures } from "@/shared/lib/sheet-gestures";
import { CREDIT_PACKS, type CreditPack } from "@/entities/credit-pack/model/packs";

export function PackPicker({
  pack,
  select,
}: {
  pack: CreditPack;
  select: (id: number) => void;
}) {
  const { t, lang } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const gestures = useRef<ReturnType<typeof bindGestures> | null>(null);
  const title = t("landing.pack_choose", "Choose a package");
  const [pending, setPending] = useState<number | null>(null);
  const selected = pending ?? pack.id;
  const amount = (item: CreditPack) =>
    item.credits.toLocaleString(lang) + " " + t("checkout.credits", "credits");
  useEffect(() => {
    const sheet = dialog.current!;
    const media = matchMedia("(max-width: 760px)");
    const setup = () => {
      gestures.current?.dispose();
      gestures.current = media.matches
        ? bindGestures(sheet, "pack-picker-head", () => sheet.close())
        : null;
    };
    setup();
    media.addEventListener("change", setup);
    return () => {
      media.removeEventListener("change", setup);
      gestures.current?.dispose();
    };
  }, []);
  function close() {
    if (gestures.current) gestures.current.dismiss();
    else {
      const sheet = dialog.current!;
      if (prefersReducedMotion()) return sheet.close();
      if (sheet.dataset.leaving) return;
      sheet.dataset.leaving = "true";
      const exit = sheet.animate(
        [
          { opacity: 1, transform: "translateY(0)" },
          { opacity: 0, transform: "translateY(5px)" },
        ],
        { duration: 150, easing: "ease-in", fill: "forwards" },
      );
      exit.onfinish = () => {
        sheet.close();
        exit.cancel();
      };
    }
  }
  return (
    <>
      <button
        className="pack-current"
        type="button"
        aria-haspopup="dialog"
        onClick={(event) => {
          const sheet = dialog.current!;
          sheet.dataset.keyboard = String(event.detail === 0);
          sheet.showModal();
          sheet
            .querySelector<HTMLButtonElement>('[aria-pressed="true"]')
            ?.focus();
        }}
      >
        <span>
          <b>{pack.name}</b>
          <small>{amount(pack)}</small>
        </span>
        <strong key={pack.id}>${pack.price.toFixed(2)}</strong>
        <svg
          width="18"
          height="18"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
        >
          <path d="m5 8 5 5 5-5" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
      <dialog
        className="pack-picker"
        ref={dialog}
        aria-labelledby="picker-title"
        data-lenis-prevent=""
        onKeyDown={(event) => {
          if (event.key === "Tab")
            event.currentTarget.dataset.keyboard = "true";
        }}
        onPointerDown={(event) => {
          event.currentTarget.dataset.keyboard = "false";
        }}
        onClose={(event) => {
          delete event.currentTarget.dataset.leaving;
          if (pending !== null && pending !== pack.id) select(pending);
          setPending(null);
        }}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const r = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < r.left ||
            event.clientX > r.right ||
            event.clientY < r.top ||
            event.clientY > r.bottom
          )
            close();
        }}
      >
        <div className="pack-picker-head">
          <h3 id="picker-title">{title}</h3>
          <button
            type="button"
            aria-label={t("landing.pack_close", "Close")}
            onClick={close}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="m4 4 12 12M16 4 4 16" />
            </svg>
          </button>
        </div>
        <section aria-label={title}>
          {CREDIT_PACKS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === selected}
              onClick={() => {
                setPending(item.id);
                close();
              }}
            >
              <span>
                <b>{item.name}</b>
                <small>{amount(item)}</small>
              </span>
              <strong>${item.price.toFixed(2)}</strong>
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                aria-hidden="true"
              >
                <circle
                  cx="10"
                  cy="10"
                  r="9"
                  stroke="currentColor"
                  fill={item.id === selected ? "currentColor" : "none"}
                />
                {item.id === selected && (
                  <path
                    d="m6 10 3 3 5-6"
                    fill="none"
                    stroke="#10251e"
                    strokeWidth="1.8"
                  />
                )}
              </svg>
            </button>
          ))}
        </section>
      </dialog>
    </>
  );
}

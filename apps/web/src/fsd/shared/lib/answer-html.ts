import DOMPurify from "dompurify";

const OWN_PICTURE = /^(?:\/api\/chat\/media\/[\w.-]+(?:\?[^#]*)?$|data:image\/|blob:)/i;

export const isOwnPicture = (src: unknown): src is string => {
  if (typeof src !== "string") return false;
  const own = typeof location === "undefined" ? "" : `${location.origin}/`;
  return OWN_PICTURE.test(own && src.startsWith(own) ? src.slice(own.length - 1) : src);
};

export const pictureHost = (src: string) => {
  try {
    return new URL(src).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export function answerHtml(html: string): string {
  const content = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ["style", "svg", "picture", "source", "video", "audio", "track", "form"],
    FORBID_ATTR: ["style", "background", "srcset", "poster"],
  });
  content.querySelectorAll("[src]").forEach((element) => {
    const src = element.getAttribute("src") ?? "";
    if (isOwnPicture(src)) return;
    if (element.tagName !== "IMG" || !/^https?:/i.test(src)) return element.remove();
    const link = document.createElement("a");
    link.href = src;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = element.getAttribute("alt")?.trim() || pictureHost(src);
    element.replaceWith(link);
  });
  return DOMPurify.sanitize(content, { ADD_ATTR: ["target"] });
}

export function diagramSvg(svg: string): string {
  return DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ["style"],
    FORBID_TAGS: ["image", "feImage"],
  })
    .replace(/@import[^;]*;?/gi, "")
    .replace(/url\(\s*(?!["']?#|&quot;#)[^)]*\)/gi, "none");
}

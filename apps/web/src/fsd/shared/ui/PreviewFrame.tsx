"use client";

import { useRef, type Ref } from "react";
import { PREVIEW_FRAME, fillPreview } from "@/shared/lib/preview-frame";

type PreviewFrameProps = Readonly<{
  html: string;
  title: string;
  sandbox: string;
  className?: string;
  ref?: Ref<HTMLIFrameElement>;
}>;

function Frame({ html, title, ...rest }: PreviewFrameProps) {
  const filled = useRef(false);
  return (
    <iframe
      {...rest}
      title={title}
      src={PREVIEW_FRAME}
      onLoad={(event) => {
        if (filled.current) return;
        filled.current = true;
        fillPreview(event.currentTarget, html);
      }}
    />
  );
}

export const PreviewFrame = (props: PreviewFrameProps) => (
  <Frame key={props.html} {...props} />
);

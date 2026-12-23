import { useEffect, useState } from "react";
import "./workspace-skeleton.css";

type Shape = "account" | "permissions" | "history" | "models" | "transcript";
const rows: Record<Shape, number> = {
  account: 1,
  permissions: 4,
  history: 3,
  models: 4,
  transcript: 3,
};
const showDelay = 150;

/** Geometry is reserved immediately; the decoration is never focusable or spoken. */
export function WorkspaceSkeleton({ shape }: { shape: Shape }) {
  const [paint, setPaint] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setPaint(true), showDelay);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      className="native-load-shape"
      data-shape={shape}
      data-painted={paint}
      aria-hidden="true"
    >
      {Array.from({ length: rows[shape] }, (_, i) => (
        <div className="native-load-row" key={i}>
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

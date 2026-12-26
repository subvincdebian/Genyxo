"use client";
import type { SyntheticEvent } from "react";

export function DashboardSidebarOverlay({ open, setOpen }: {
  open: boolean;
  setOpen: (open: boolean) => void;
  dispatch: (name: string, event: SyntheticEvent<Element>) => unknown;
  ready: boolean;
}) {
  return <div className={open ? "sidebar-overlay active" : "sidebar-overlay"} onClick={() => setOpen(false)} id="sidebarOverlay"></div>;
}

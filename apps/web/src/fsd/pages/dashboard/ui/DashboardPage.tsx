"use client";
import { useState } from "react";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  DashboardAdminNavbar,
  DashboardAdminLayout,
  DashboardSidebarOverlay,
} from "@/widgets/dashboard";
export function DashboardPage() {
  useLocalizedMetadata(undefined, undefined);
  const [open, setOpen] = useState(false);
  const { dispatch, ready } = usePlatformActions();
  return (
    <>
      <DashboardAdminNavbar open={open} setOpen={setOpen} dispatch={dispatch} ready={ready} />
      <DashboardAdminLayout open={open} setOpen={setOpen} dispatch={dispatch} ready={ready} />
      <DashboardSidebarOverlay open={open} setOpen={setOpen} dispatch={dispatch} ready={ready} />
    </>
  );
}

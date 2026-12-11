"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  DashboardAdminNavbar,
  DashboardAdminLayout,
  DashboardSidebarOverlay,
} from "@/widgets/dashboard";
export function DashboardPage() {
  useLocalizedMetadata(undefined, undefined);
  const { dispatch, ready } = usePlatformActions();
  return (
    <>
      <DashboardAdminNavbar dispatch={dispatch} ready={ready} />
      <DashboardAdminLayout dispatch={dispatch} ready={ready} />
      <DashboardSidebarOverlay dispatch={dispatch} ready={ready} />
    </>
  );
}

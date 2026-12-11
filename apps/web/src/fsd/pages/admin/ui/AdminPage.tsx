"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  AdminNavbar,
  AdminAdminContainer,
  AdminLangModal,
  AdminReplyModal,
} from "@/widgets/admin";
export function AdminPage() {
  useLocalizedMetadata("admin.meta_title", undefined);
  const { dispatch, ready } = usePlatformActions();
  return (
    <>
      <AdminNavbar dispatch={dispatch} ready={ready} />
      <AdminAdminContainer dispatch={dispatch} ready={ready} />
      <AdminLangModal dispatch={dispatch} ready={ready} />
      <AdminReplyModal dispatch={dispatch} ready={ready} />
    </>
  );
}

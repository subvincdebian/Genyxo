"use client";
import { usePlatformActions } from "@/shared/lib/use-platform-actions";
import { useLocalizedMetadata } from "@/shared/i18n";
import {
  NotificationsToastContainer,
  NotificationsNavbar,
  NotificationsNotifContainer,
  NotificationsFaqWindow,
  NotificationsLangModal,
} from "@/widgets/notifications";
export function NotificationsPage() {
  useLocalizedMetadata(
    "notifications.meta_title",
    "notifications.meta_description",
  );
  const { dispatch, ready } = usePlatformActions();
  return (
    <>
      <NotificationsToastContainer dispatch={dispatch} ready={ready} />
      <NotificationsNavbar dispatch={dispatch} ready={ready} />
      <NotificationsNotifContainer dispatch={dispatch} ready={ready} />
      <NotificationsFaqWindow dispatch={dispatch} ready={ready} />
      <NotificationsLangModal dispatch={dispatch} ready={ready} />
    </>
  );
}

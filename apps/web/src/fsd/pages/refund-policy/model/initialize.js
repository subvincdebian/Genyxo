import { initializeTermsOfServiceInline0 as initialize0 } from "@/features/terms-of-service";

/**
 * The refund policy shares the legal pages' navbar, footer and sidebar, so it
 * registers the same actions as the Terms of Service controller.
 */
export default function initialize(scope) {
  const context = scope.context;
  initialize0(scope, context);
  scope.register("terms-of-service-0", () => context.closeMenu());
  scope.register("terms-of-service-1", () => context.toggleMobileMenu());
  for (let index = 2; index <= 10; index++)
    scope.register(`terms-of-service-${index}`, () =>
      scope.window.closeSidebarOnMobile(),
    );
  scope.register("refund-policy-section", () =>
    scope.window.closeSidebarOnMobile(),
  );
  scope.listen(document, "genyxo:notifications-read", () =>
    context.updateNotificationsBadge?.(),
  );
  scope.listen(document, "genyxo:toast", (event) =>
    context.showToast?.(event.detail.message, event.detail.type),
  );
  scope.expose("closeSidebarOnMobile", () => {
    if (window.innerWidth <= 992) context.closeMenu();
  });
  scope.expose(
    "toggleSidebar",
    (context.toggleSidebar = () => {
      document.getElementById("sidebar")?.classList.toggle("active");
      document.getElementById("sidebar-overlay")?.classList.toggle("active");
    }),
  );
  scope.expose("openTab", () => {});
}

import { initializeChatHead0 as initialize0 } from "@/features/chat";
import { initializeChatHead1 as initialize1 } from "@/features/chat";
import { initializeScript as initialize2 } from "@/features/platform";
import { initializeChat as initialize3 } from "@/features/conversation";
import { initializeChatInline0 as initialize4 } from "@/features/chat";
import { initializeChatInline1 as initialize5 } from "@/features/chat";
import { initializeChatInline2 as initialize6 } from "@/features/chat";
import { initializeChatInline3 as initialize7 } from "@/features/chat";
import { initializeChatInline4 as initialize8 } from "@/features/chat";
import { track } from "@/shared/lib/funnel";
export default function initialize(scope) {
  const context = scope.context;
  track("chat_view");
  context.workspaceManaged = Boolean(document.querySelector(".workspace-shell"));
  initialize0(scope, context);
  initialize1(scope, context);
  initialize2(scope, context);
  initialize3(scope, context);
  initialize4(scope, context);
  initialize5(scope, context);
  if (!context.workspaceManaged) initialize6(scope, context);
  initialize7(scope, context);
  if (!context.workspaceManaged) initialize8(scope, context);
  scope.register("chat-0", function (event) {
    context.toggleSidebar();
  });
  scope.register("chat-1", function (event) {
    context.startNewChat(event);
  });
  scope.register("chat-2", function (event) {
    return false;
  });
  scope.register("chat-3", function (event) {
    context.setTheme("system");
  });
  scope.register("chat-4", function (event) {
    context.setTheme("dark");
  });
  scope.register("chat-5", function (event) {
    context.setTheme("light");
  });
  scope.register("chat-6", function (event) {
    scope.window.open("policies/privacy-policy.html", "_blank");
  });
  scope.register("chat-7", function (event) {
    scope.window.open("policies/terms-of-service.html", "_blank");
  });
  scope.register("chat-8", function (event) {
    context.toggleSidebar();
  });
  scope.register("chat-9", function (event) {
    return false;
  });
  scope.register("chat-10", function (event) {
    context.setTheme("system");
  });
  scope.register("chat-11", function (event) {
    context.setTheme("dark");
  });
  scope.register("chat-12", function (event) {
    context.setTheme("light");
  });
  scope.register("chat-13", function (event) {
    scope.window.open("policies/privacy-policy.html", "_blank");
  });
  scope.register("chat-14", function (event) {
    scope.window.open("policies/terms-of-service.html", "_blank");
  });
  scope.register("chat-15", function (event) {
    scope.window.location.href = "index.html#products";
  });
  scope.register("chat-16", function (event) {
    const model = document.getElementById("modelSelect");
    if (model) {
      model.value = "openai/dall-e-3";
      model.dispatchEvent(new Event("change"));
    }
    context.setInput("Generate a futuristic image");
  });
  scope.register("chat-17", function (event) {
    const model = document.getElementById("modelSelect");
    if (model) {
      model.value = "google/gemini-3.5-flash-lite";
      model.dispatchEvent(new Event("change"));
    }
    context.setInput("Write a Python script");
  });
  scope.register("chat-18", function (event) {
    const model = document.getElementById("modelSelect");
    if (model) {
      model.value = "kling-video";
      model.dispatchEvent(new Event("change"));
    }
    context.setInput("Create a short video");
  });
  scope.register("chat-19", function (event) {
    scope.window.openFaqPage("page-general");
  });
  scope.register("chat-20", function (event) {
    scope.window.openFaqPage("page-subscription");
  });
  scope.register("chat-21", function (event) {
    scope.window.openFaqPage("page-models");
  });
  scope.register("chat-22", function (event) {
    scope.window.openFaqPage("page-errors");
  });
  scope.listen(document, "genyxo:notifications-read", () =>
    context.updateNotificationsBadge?.(),
  );
  scope.listen(document, "genyxo:toast", (event) =>
    context.showToast?.(event.detail.message, event.detail.type),
  );
  if (context.loadProducts) {
    scope.listen(document, "genyxo:language", () => context.loadProducts());
    scope.onReady(() => context.loadProducts());
  }
  scope.expose("openLangModal", () => {
    const modal = document.getElementById("langModal");
    if (modal) modal.style.display = "flex";
  });
  scope.listen(document, "click", (event) => {
    const button = event.target.closest?.(
      '[data-i18n="menu.language"]',
    )?.parentElement;
    if (button && button.contains(event.target)) {
      event.preventDefault();
      const modal = document.getElementById("langModal");
      if (modal) modal.style.display = "flex";
    }
    if (event.target.closest?.("#closeLangModal")) {
      const modal = document.getElementById("langModal");
      if (modal) modal.style.display = "none";
    }
  });
}

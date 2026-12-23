import { Component, type ReactNode } from "react";
import { Folds } from "./Folds";
import { usePreferences } from "./preferences-context";
import { Button } from "./ui";

function Crashed() {
  const { t } = usePreferences();
  return (
    <main className="gx-sign-in">
      <Folds active={false} />
      <div role="alert">
        <h1>{t("Something broke", "Что-то сломалось")}</h1>
        <p>
          {t(
            "Your chats are saved. Reload the window to continue.",
            "Чаты сохранены. Перезагрузите окно, чтобы продолжить.",
          )}
        </p>
        <Button
          tone="primary"
          icon="retry"
          onClick={() => window.location.reload()}
        >
          {t("Reload", "Перезагрузить")}
        </Button>
      </div>
    </main>
  );
}

export class CrashGuard extends Component<
  { children: ReactNode },
  { crashed: boolean }
> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  render() {
    return this.state.crashed ? <Crashed /> : this.props.children;
  }
}

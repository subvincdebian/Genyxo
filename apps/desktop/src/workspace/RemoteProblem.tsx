import { readFailure } from "./contracts";
import { openExternal } from "./Markdown";
import { usePreferences } from "./preferences-context";
import { Button, Empty } from "./ui";

export function RemoteProblem({
  title,
  error,
  site,
  onRetry,
}: {
  title: string;
  error: unknown;
  site: string;
  onRetry: () => Promise<void>;
}) {
  const { t, explain } = usePreferences();
  const missing = readFailure(error).code === "missing";
  return (
    <Empty
      title={title}
      text={
        missing
          ? t(
              "The Genyxo server does not offer this to the app yet. It works on the site.",
              "Сервер Genyxo пока не отдаёт это приложению. На сайте всё работает.",
            )
          : explain(error)
      }
      action={
        missing ? (
          <Button icon="external" onClick={() => openExternal(site)}>
            {t("Open on the site", "Открыть на сайте")}
          </Button>
        ) : (
          <Button onClick={() => void onRetry()}>
            {t("Try again", "Повторить")}
          </Button>
        )
      }
    />
  );
}

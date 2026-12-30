import { useCallback, useEffect } from "react";
import { browserApi, type ChromeLink } from "../browser-api";
import { chromeBrowsers, onChromeBrowsers } from "../browser-instance";
import { usePreferences } from "../preferences-context";
import { Button, CopyButton, Icon, Switch, useFeedback } from "../ui";
import { useRemote } from "../use-remote";
import { Loaded, Section, Setting } from "./parts";

const EXTENSIONS = "chrome://extensions";

export function BrowserSettings() {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const source = useRemote(useCallback(() => browserApi.chrome("state"), []));
  const { change } = source;
  useEffect(
    () =>
      onChromeBrowsers(() =>
        change((now) => ({ ...now, browsers: chromeBrowsers() })),
      ),
    [change],
  );
  const run = (step: "on" | "off" | "folder") =>
    browserApi.chrome(step).then((next) => change(() => next), report);
  const name = t("Work in Chrome and Edge", "Работа в Chrome и Edge");
  return (
    <Loaded source={source} rows={2}>
      {(link) => (
        <Section
          title={t("Your own browser", "Ваш браузер")}
          note={t(
            "Genyxo gets a side panel there and works in the tabs you give it, with your sign-ins. Sending, paying and deleting always wait for you. Banks and password managers stay closed.",
            "Там появится боковая панель Genyxo. Он работает во вкладках, которые вы ему дали, с вашими входами. Отправка, оплата и удаление всегда ждут вас. Банки и менеджеры паролей закрыты.",
          )}
        >
          <Setting
            id="chrome"
            label={name}
            note={
              !link.on
                ? t("Turned off", "Выключено")
                : link.browsers.length
                  ? t(
                      `Connected: ${link.browsers.join(", ")}`,
                      `Подключено: ${link.browsers.join(", ")}`,
                    )
                  : t(
                      "Waiting for the extension",
                      "Жду расширение в браузере",
                    )
            }
          >
            <Switch
              label={name}
              checked={link.on}
              onChange={(on) => void run(on ? "on" : "off")}
            />
          </Setting>
          {link.on && !link.browsers.length && (
            <Steps link={link} onFolder={() => void run("folder")} />
          )}
        </Section>
      )}
    </Loaded>
  );
}

function Steps({ link, onFolder }: { link: ChromeLink; onFolder: () => void }) {
  const { t } = usePreferences();
  return (
    <ol className="gx-link-steps">
      <li>
        <p>
          {t(
            "Open this address in Chrome or Edge.",
            "Откройте этот адрес в Chrome или Edge.",
          )}
        </p>
        <span className="gx-link-value">
          <code>{EXTENSIONS}</code>
          <CopyButton
            label={t("Copy the address", "Копировать адрес")}
            value={() => EXTENSIONS}
          />
        </span>
      </li>
      <li>
        <p>
          {t(
            "Turn on “Developer mode” on that page.",
            "Включите на этой странице «Режим разработчика».",
          )}
        </p>
      </li>
      <li>
        <p>
          {t(
            "Press “Load unpacked” and choose this folder.",
            "Нажмите «Загрузить распакованное» и выберите эту папку.",
          )}
        </p>
        <span className="gx-link-value">
          <code title={link.folder}>{link.folder}</code>
          <CopyButton
            label={t("Copy the path", "Копировать путь")}
            value={() => link.folder}
          />
          <Button onClick={onFolder}>
            <Icon name="folder" />
            {t("Open", "Открыть")}
          </Button>
        </span>
      </li>
    </ol>
  );
}

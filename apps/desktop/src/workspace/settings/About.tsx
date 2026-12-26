import { useEffect, useState } from "react";
import { policyUrls, supportUrl } from "../../native-workspace/product-help";
import { api } from "../api";
import { openExternal } from "../Markdown";
import { usePreferences } from "../preferences-context";
import { Icon } from "../ui";
import { Section, Setting } from "./parts";

export function About() {
  const { t } = usePreferences();
  const [version, setVersion] = useState("");
  useEffect(() => {
    void api.version().then(setVersion, () => {});
  }, []);
  const links = [
    [t("Support", "Поддержка"), supportUrl],
    [t("Terms of service", "Условия использования"), policyUrls.terms],
    [t("Privacy policy", "Конфиденциальность"), policyUrls.privacy],
  ] as const;
  return (
    <Section>
      <Setting id="version" label={t("Version", "Версия")}>
        <span className="gx-value">{version}</span>
      </Setting>
      {links.map(([label, url]) => (
        <button
          key={url}
          type="button"
          data-setting={url === supportUrl ? "support" : undefined}
          className="gx-setting is-link"
          onClick={() => openExternal(url)}
        >
          <span>{label}</span>
          <Icon name="external" />
        </button>
      ))}
    </Section>
  );
}

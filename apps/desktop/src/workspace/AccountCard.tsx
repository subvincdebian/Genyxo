import { useWorkspace } from "./app-context";
import { useAvatar } from "./avatar";
import { creditWord } from "./chat-work";
import { openExternal } from "./Markdown";
import { usePreferences } from "./preferences-context";
import { Icon, MenuItems, Popover, useFeedback } from "./ui";

export function AccountCard() {
  const { t, lang, locale } = usePreferences();
  const { confirm, report } = useFeedback();
  const {
    profile,
    profileFailed,
    refreshProfile,
    credits,
    openSettings,
    signOut,
  } = useWorkspace();
  const avatar = useAvatar();
  const name = profile?.name ?? profile?.email;
  const left = credits === null ? null : Math.floor(credits);
  const balance =
    left === null
      ? null
      : `${left.toLocaleString(locale)} ${creditWord(left, lang)}`;
  const title = t("Account and settings", "Аккаунт и настройки");
  const leave = () =>
    void signOut().catch((error: unknown) => report(error, leave));
  return (
    <Popover
      className="gx-account"
      popupClassName="gx-account-menu"
      label={[name, balance, title].filter(Boolean).join(", ")}
      title={title}
      trigger={
        <>
          <span className="gx-avatar gx-secret" aria-hidden="true">
            {avatar ? (
              <img src={avatar} alt="" />
            ) : (
              (name ?? "G").slice(0, 1).toUpperCase()
            )}
          </span>
          <span className="gx-account-text">
            {name || profileFailed ? (
              <strong className="gx-account-name gx-secret">
                {name ?? t("Profile did not load", "Профиль не загрузился")}
              </strong>
            ) : (
              <i className="gx-bone gx-account-bone" />
            )}
            {balance !== null && (
              <span
                className="gx-credits gx-secret"
                data-empty={(left ?? 0) <= 0 || undefined}
              >
                <Icon name="spark" />
                {balance}
              </span>
            )}
          </span>
          <span className="gx-account-arrow" aria-hidden="true">
            <Icon name="down" />
          </span>
        </>
      }
    >
      {(close) => (
        <>
          {profile?.email && (
            <p className="gx-account-mail gx-secret">{profile.email}</p>
          )}
          <MenuItems
            close={close}
            items={[
              ...(profileFailed
                ? ([
                    {
                      label: t("Load the profile again", "Загрузить профиль"),
                      icon: "retry",
                      onSelect: () =>
                        void refreshProfile().catch((error: unknown) =>
                          report(error),
                        ),
                    },
                    "-",
                  ] as const)
                : []),
              {
                label: t("Profile", "Профиль"),
                icon: "person",
                onSelect: () => openSettings("account"),
              },
              {
                label: t("Settings", "Настройки"),
                icon: "settings",
                onSelect: () => openSettings("general"),
              },
              {
                label: t("Balance and purchases", "Баланс и покупки"),
                icon: "star",
                onSelect: () => openSettings("billing"),
              },
              {
                label: t("Usage", "Использование"),
                icon: "activity",
                onSelect: () => openSettings("usage"),
              },
              "-",
              {
                label: t("Get help", "Помощь"),
                icon: "help",
                onSelect: () => openExternal("https://genyxo.com/support"),
              },
              {
                label: t("Sign out", "Выйти"),
                icon: "leave",
                onSelect: () =>
                  confirm({
                    title: t("Sign out?", "Выйти из аккаунта?"),
                    text: t(
                      "Chats stay in your Genyxo account",
                      "Чаты останутся в аккаунте Genyxo",
                    ),
                    action: t("Sign out", "Выйти"),
                    onConfirm: leave,
                  }),
              },
            ]}
          />
        </>
      )}
    </Popover>
  );
}

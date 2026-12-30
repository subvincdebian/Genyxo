import {
  useId,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  CHAT_MODELS,
  chatModelFamily,
  chatModelIcon,
  groupChatModels,
  MIXED_FAMILY,
} from "@/entities/chat-model";
import type { Models, OwnModel } from "./contracts";
import {
  ROUTES,
  toggleFavourite,
  useFavourites,
  useRoute,
  type Route,
} from "./model-choice";
import { ownModelName } from "./own-keys";
import { usePreferences } from "./preferences-context";
import { Icon, Popover } from "./ui";
import "./models.css";

const files: Record<string, string> = import.meta.glob(
  "../../../web/public/images/**/*.{svg,png}",
  { eager: true, query: "?url", import: "default" },
);
const pictures = new Map(
  Object.entries(files).map(([path, url]) => [
    path.slice(path.indexOf("/images/")),
    url,
  ]),
);
const PLAIN =
  /openai-mark|zai-mark|ibm-mark|flux-mark|leonardo-mark|liquid-mark|meta-icon|qwen-icon|model-open|grok/;
const places = new Map(CHAT_MODELS.map((item, index) => [item.id, index]));
const placeOf = (id: string) => places.get(id) ?? places.size;

type Item = Readonly<{ id: string; label: string; note: ReactNode }>;

function Mark({ path }: { path: string }) {
  const url = pictures.get(path);
  if (!url) return <Icon name="spark" />;
  return PLAIN.test(path) ? (
    <span
      className="gx-model-mark is-plain"
      style={{ "--mark": `url("${url}")` } as CSSProperties}
      aria-hidden="true"
    />
  ) : (
    <img className="gx-model-mark" src={url} alt="" draggable={false} />
  );
}

export type ModelChoice = Readonly<{
  models: Models | null;
  ownModels: readonly OwnModel[];
  model: string;
  setModel: (id: string) => void;
}>;

export function ModelMenu({
  autoExtra,
  onConnect,
  ...choice
}: ModelChoice & { autoExtra?: ReactNode; onConnect: () => void }) {
  const { t } = usePreferences();
  const { models, ownModels, model, setModel } = choice;
  const auto = models?.auto ?? "auto";
  const label =
    model === auto
      ? t("Auto", "Авто")
      : ([...(models?.items ?? []), ...ownModels].find(
          (item) => item.id === model,
        )?.label ?? ownModelName(model));
  return (
    <Popover
      className="gx-picker gx-model-trigger"
      popupClassName="gx-models"
      label={t(`Model: ${label}`, `Модель: ${label}`)}
      disabled={!models}
      trigger={
        <>
          <Mark
            key={model}
            path={chatModelIcon(model === auto ? "auto" : model)}
          />
          <span>{label}</span>
          <Icon name="down" />
        </>
      }
    >
      {(close) => (
        <ModelList
          {...choice}
          auto={auto}
          autoExtra={autoExtra}
          choose={(id) => {
            setModel(id);
            close();
          }}
          connect={() => {
            close();
            onConnect();
          }}
        />
      )}
    </Popover>
  );
}

function ModelList({
  models,
  ownModels,
  model,
  auto,
  autoExtra,
  choose: pick,
  connect,
}: ModelChoice & {
  auto: string;
  autoExtra?: ReactNode;
  choose: (id: string) => void;
  connect: () => void;
}) {
  const { t } = usePreferences();
  const favourites = useFavourites();
  const [route, setRoute] = useRoute();
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const choose = (id: string) => {
    setQuery("");
    pick(id);
  };
  const catalogue = [...(models?.items ?? [])].sort(
    (a, b) => placeOf(a.id) - placeOf(b.id),
  );
  const groups = groupChatModels(
    catalogue.map((item) => ({
      id: item.id,
      label: item.label,
      provider: chatModelFamily(item.id),
      icon: chatModelIcon(item.id),
      mode: "chat",
      credits: item.creditCost,
    })),
    favourites,
  )
    .map((group) => ({
      ...group,
      title:
        group.name === MIXED_FAMILY
          ? t("More models", "Другие модели")
          : group.name,
      items: group.models
        .filter((item) =>
          `${item.label} ${group.name}`.toLowerCase().includes(wanted),
        )
        .map((item): Item => ({
          id: item.id,
          label: item.label,
          note: item.credits || t("free", "бесплатно"),
        })),
    }))
    .filter((group) => group.items.length);
  const own = ownModels
    .filter((item) =>
      `${item.label} ${item.service}`.toLowerCase().includes(wanted),
    )
    .map((item): Item => ({
      id: item.id,
      label: item.label,
      note: item.service,
    }));
  const [open, setOpen] = useState<string | null>(
    () =>
      groups.find((group) => group.items.some((item) => item.id === model))
        ?.name ?? null,
  );
  const first = groups[0]?.items[0] ?? own[0];
  const routes: Readonly<Record<Route, string>> = {
    economy: t("Cheaper", "Дешевле"),
    balanced: t("Balanced", "Баланс"),
    quality: t("Smarter", "Умнее"),
  };
  const row = (item: Item, shown: boolean) => (
    <ModelRow
      key={item.id}
      item={item}
      chosen={model === item.id}
      shown={shown}
      favourite={favourites.includes(item.id)}
      onChoose={() => choose(item.id)}
    />
  );
  return (
    <>
      {catalogue.length + ownModels.length > 8 && (
        <input
          className="gx-popover-search"
          data-autofocus
          value={query}
          placeholder={t("Find a model", "Найти модель")}
          aria-label={t("Find a model", "Найти модель")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (wanted && first) choose(first.id);
          }}
        />
      )}
      <div className="gx-popover-list">
        {!wanted && (
          <>
            <button
              type="button"
              data-item
              role="menuitemradio"
              aria-checked={model === auto}
              className="gx-item"
              onClick={() => choose(auto)}
            >
              <Mark path={chatModelIcon("auto")} />
              <span className="gx-item-label">
                {t("Auto", "Авто")}
                <small>
                  {t(
                    "Genyxo picks a model for each request",
                    "Genyxo подбирает модель под запрос",
                  )}
                </small>
              </span>
              {model === auto && <Icon name="check" />}
            </button>
            <div
              className="gx-routes"
              role="group"
              aria-label={t("How Auto chooses", "Как выбирает «Авто»")}
              style={{ "--at": ROUTES.indexOf(route) } as CSSProperties}
            >
              {ROUTES.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={route === value}
                  onClick={() => {
                    setRoute(value);
                    if (model !== auto) choose(auto);
                  }}
                >
                  {routes[value]}
                </button>
              ))}
            </div>
            {model === auto && autoExtra}
          </>
        )}
        {groups.map((group) => (
          <Family
            key={group.name}
            title={group.title}
            icon={group.icon}
            count={group.items.length}
            open={wanted !== "" || open === group.name}
            onToggle={(value) => setOpen(value ? group.name : null)}
          >
            {(shown) => group.items.map((item) => row(item, shown))}
          </Family>
        ))}
        {own.length > 0 && (
          <p className="gx-models-title">{t("Your key", "Ваш ключ")}</p>
        )}
        {own.map((item) => row(item, true))}
        {!wanted && ownModels.length === 0 && (
          <button
            type="button"
            data-item
            role="menuitem"
            className="gx-item"
            onClick={connect}
          >
            <Icon name="key" />
            <span className="gx-item-label">
              {t("Use your own API key", "Подключить свой API-ключ")}
            </span>
          </button>
        )}
        {!first && wanted && (
          <p className="gx-popover-empty">
            {t("Nothing found", "Ничего не найдено")}
          </p>
        )}
      </div>
    </>
  );
}

function Family({
  title,
  icon,
  count,
  open,
  onToggle,
  children,
}: {
  title: string;
  icon: string;
  count: number;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: (shown: boolean) => ReactNode;
}) {
  const id = useId();
  const keys = (event: KeyboardEvent) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    onToggle(event.key === "ArrowRight");
  };
  return (
    <section className="gx-family" data-open={open || undefined}>
      <button
        type="button"
        data-item
        role="menuitem"
        className="gx-item gx-family-head"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => onToggle(!open)}
        onKeyDown={keys}
      >
        <Mark path={icon} />
        <span className="gx-item-label">{title}</span>
        <span className="gx-cost">{count}</span>
        <Icon name="down" />
      </button>
      <div className="gx-family-fold" id={id} inert={!open}>
        <div role="group" aria-label={title}>
          {children(open)}
        </div>
      </div>
    </section>
  );
}

function ModelRow({
  item,
  chosen,
  shown,
  favourite,
  onChoose,
}: {
  item: Item;
  chosen: boolean;
  shown: boolean;
  favourite: boolean;
  onChoose: () => void;
}) {
  const { t } = usePreferences();
  const star = favourite
    ? t(
        `Remove ${item.label} from favourites`,
        `Убрать ${item.label} из избранного`,
      )
    : t(
        `Add ${item.label} to favourites`,
        `Добавить ${item.label} в избранное`,
      );
  return (
    <div className="gx-model-row">
      <button
        type="button"
        data-item={shown || undefined}
        role="menuitemradio"
        aria-checked={chosen}
        className="gx-item"
        title={ownModelName(item.id)}
        onClick={onChoose}
      >
        <Mark path={chatModelIcon(item.id)} />
        <span className="gx-item-label">{item.label}</span>
        <span
          className="gx-cost"
          title={
            typeof item.note === "number"
              ? t("Credits per request", "Кредитов за запрос")
              : undefined
          }
        >
          {item.note}
        </span>
        {chosen && <Icon name="check" />}
      </button>
      <button
        type="button"
        className="gx-model-star"
        aria-pressed={favourite}
        aria-label={star}
        title={star}
        onClick={() => toggleFavourite(item.id)}
      >
        <Icon name="star" />
      </button>
    </div>
  );
}

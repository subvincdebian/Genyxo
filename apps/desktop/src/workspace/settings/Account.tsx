import { useEffect, useRef, useState } from "react";
import { normalizeDisplayName } from "../../native-workspace/account-data";
import { api } from "../api";
import { useWorkspace } from "../app-context";
import { forgetAvatar, useAvatar } from "../avatar";
import { usePreferences } from "../preferences-context";
import { Button, Dialog, IconButton, useFeedback } from "../ui";
import { Section, Setting, Slider } from "./parts";

function AccountName() {
  const { t, explain } = usePreferences();
  const { notify } = useFeedback();
  const { profile, refreshProfile } = useWorkspace();
  const [value, setValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const name = profile?.name ?? "";
  const label = t("Name", "Имя");
  const next = value === null ? null : normalizeDisplayName(value);
  async function save() {
    if (!next) return;
    setSaving(true);
    try {
      await api.saveName(next);
      await refreshProfile().catch(() => {});
      setValue(null);
    } catch (error) {
      notify(explain(error), { tone: "error" });
    } finally {
      setSaving(false);
    }
  }
  return (
    <Setting id="name" label={label}>
      {value === null ? (
        <span className="gx-value">
          {name || t("Not set", "Не указано")}
          <IconButton
            icon="pencil"
            label={t("Edit name", "Изменить имя")}
            disabled={!profile}
            onClick={() => setValue(name)}
          />
        </span>
      ) : (
        <form
          className="gx-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <input
            className="gx-input"
            ref={(element) => element?.focus()}
            value={value}
            maxLength={50}
            aria-label={label}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              setValue(null);
            }}
          />
          <Button type="submit" busy={saving} disabled={!next || next === name}>
            {t("Save", "Сохранить")}
          </Button>
        </form>
      )}
    </Setting>
  );
}

const SIDE = 384;
const VIEW = 240;

function Crop({
  image,
  onSave,
  onClose,
}: {
  image: HTMLImageElement;
  onSave: (data: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [zoom, setZoom] = useState(100);
  const [saving, setSaving] = useState(false);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const held = useRef<{ x: number; y: number } | null>(null);
  const least = Math.max(VIEW / image.width, VIEW / image.height);
  const scale = (least * zoom) / 100;
  const reach = (value: number, size: number) => {
    const free = Math.max(0, (size * scale - VIEW) / 2);
    return Math.min(free, Math.max(-free, value));
  };
  const x = reach(at.x, image.width);
  const y = reach(at.y, image.height);
  useEffect(() => {
    const paper = canvas.current?.getContext("2d");
    if (!paper) return;
    const grow = SIDE / VIEW;
    const width = image.width * scale * grow;
    const height = image.height * scale * grow;
    paper.fillStyle = "#ffffff";
    paper.fillRect(0, 0, SIDE, SIDE);
    paper.imageSmoothingQuality = "high";
    paper.drawImage(
      image,
      (SIDE - width) / 2 + x * grow,
      (SIDE - height) / 2 + y * grow,
      width,
      height,
    );
  }, [image, scale, x, y]);
  const size = t("Size", "Размер");
  return (
    <Dialog
      title={t("Your photo", "Ваше фото")}
      className="is-small"
      onClose={onClose}
    >
      {(close) => (
        <>
          <canvas
            ref={canvas}
            className="gx-crop"
            width={SIDE}
            height={SIDE}
            tabIndex={0}
            role="img"
            aria-label={t(
              "Drag the photo or use the arrow keys",
              "Перетащите фото или двигайте стрелками",
            )}
            onKeyDown={(event) => {
              const move = {
                ArrowLeft: [-8, 0],
                ArrowRight: [8, 0],
                ArrowUp: [0, -8],
                ArrowDown: [0, 8],
              }[event.key];
              if (!move) return;
              event.preventDefault();
              setAt({ x: x + move[0], y: y + move[1] });
            }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              held.current = { x: event.clientX - x, y: event.clientY - y };
            }}
            onPointerMove={(event) => {
              if (held.current)
                setAt({
                  x: event.clientX - held.current.x,
                  y: event.clientY - held.current.y,
                });
            }}
            onPointerUp={() => (held.current = null)}
            onPointerCancel={() => (held.current = null)}
          />
          <Slider
            label={size}
            value={zoom}
            min={100}
            max={300}
            unit="%"
            onChange={setZoom}
          />
          <footer className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button
              tone="primary"
              busy={saving}
              onClick={() => {
                const data = canvas.current?.toDataURL("image/jpeg", 0.88);
                if (!data) return;
                setSaving(true);
                void onSave(data).then((saved) =>
                  saved ? close() : setSaving(false),
                );
              }}
            >
              {t("Save", "Сохранить")}
            </Button>
          </footer>
        </>
      )}
    </Dialog>
  );
}

function Photo() {
  const { t } = usePreferences();
  const { report, notify } = useFeedback();
  const { profile } = useWorkspace();
  const avatar = useAvatar();
  const input = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const label = t("Photo", "Фото");
  const save = async (data: string) => {
    try {
      await api.saveAvatar(data);
      forgetAvatar();
      return true;
    } catch (error) {
      report(error, () => void save(data));
      return false;
    }
  };
  async function choose(file: File) {
    const reader = new FileReader();
    const source = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const next = new Image();
    next.src = source;
    await next.decode();
    setImage(next);
  }
  return (
    <Setting id="photo" label={label} note="PNG, JPG, WebP, GIF">
      <span className="gx-value">
        <span className="gx-face gx-secret" aria-hidden="true">
          {avatar ? (
            <img src={avatar} alt="" />
          ) : (
            (profile?.name || profile?.email || "G").slice(0, 1).toUpperCase()
          )}
        </span>
        <Button onClick={() => input.current?.click()}>
          {avatar ? t("Change", "Изменить") : t("Choose", "Выбрать")}
        </Button>
        {avatar && (
          <IconButton
            icon="trash"
            label={t("Remove the photo", "Убрать фото")}
            onClick={() => void save("")}
          />
        )}
        <input
          ref={input}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file)
              choose(file).catch(() =>
                notify(
                  t(
                    "This picture could not be opened.",
                    "Не удалось открыть эту картинку.",
                  ),
                  { tone: "error" },
                ),
              );
          }}
        />
      </span>
      {image && (
        <Crop image={image} onSave={save} onClose={() => setImage(null)} />
      )}
    </Setting>
  );
}

export function Account() {
  const { t, explain } = usePreferences();
  const { profile, profileFailed, refreshProfile, signOut, openSettings } =
    useWorkspace();
  const [loading, setLoading] = useState(false);
  const { notify } = useFeedback();
  const [leaving, setLeaving] = useState(false);
  return (
    <>
      <Section>
        {profileFailed && (
          <Setting
            id="profile-failed"
            label={t("Profile did not load", "Профиль не загрузился")}
            note={t(
              "Genyxo tries again by itself every 30 seconds.",
              "Genyxo сам повторяет попытку каждые 30 секунд.",
            )}
          >
            <Button
              busy={loading}
              onClick={() => {
                setLoading(true);
                void refreshProfile()
                  .catch((error: unknown) =>
                    notify(explain(error), { tone: "error" }),
                  )
                  .finally(() => setLoading(false));
              }}
            >
              {t("Try again", "Повторить")}
            </Button>
          </Setting>
        )}
        <Photo />
        <AccountName />
        <Setting id="email" label={t("Email", "Почта")}>
          <span className="gx-value gx-secret">{profile?.email ?? "—"}</span>
        </Setting>
      </Section>
      <Section>
        <Setting
          id="sign-out"
          label={t("Sign out on this device", "Выйти на этом устройстве")}
          note={t(
            "Chats stay in your Genyxo account",
            "Чаты останутся в аккаунте Genyxo",
          )}
        >
          <Button
            busy={leaving}
            onClick={() => {
              setLeaving(true);
              void signOut().catch((error: unknown) => {
                setLeaving(false);
                notify(explain(error), { tone: "error" });
              });
            }}
          >
            {t("Sign out", "Выйти")}
          </Button>
        </Setting>
        <Setting
          label={t("Delete the account", "Удалить аккаунт")}
          note={t(
            "In the Data section, with 14 days to change your mind",
            "В разделе «Данные», есть 14 дней, чтобы передумать",
          )}
        >
          <Button onClick={() => openSettings("data")}>
            {t("Open", "Открыть")}
          </Button>
        </Setting>
      </Section>
    </>
  );
}

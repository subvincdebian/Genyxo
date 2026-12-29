import { useEffect, useState, type CSSProperties } from "react";
import {
  DEFAULT_PET,
  PET_CELL,
  PETS,
  updatePetSettings,
} from "@/shared/lib/pets";
import { api } from "../api";
import { useWorkspace } from "../app-context";
import { petArt } from "../pet-art";
import {
  petModel,
  petOffersScreen,
  savePetModel,
  savePetOffersScreen,
  usePetSettings,
} from "../pet-settings";
import { usePreferences } from "../preferences-context";
import { NameDialog } from "../NameDialog";
import { useScheduleSummary } from "../schedule-words";
import { scheduled } from "../pet/task-schedule";
import { PetSchedule } from "./PetSchedule";
import { changeSavedTasks, useSavedTasks } from "../pet/saved-tasks";
import { useDesktop } from "../desktop-store";
import { Button, Icon, IconButton, Menu, Switch, useFeedback } from "../ui";
import { GlobalKey, useSaveDesktop } from "./DesktopApp";
import { Section, Select, Setting, Slider } from "./parts";

const HIGH = 88;
const wide = (HIGH * PET_CELL.width) / PET_CELL.height;
const about: Readonly<Record<string, string>> = {
  nyx: "Светлый кристальный дух: идеи с ним не тускнеют",
  tangle: "Котёнок-клубок, распутает самую сложную задачу",
  mothy: "Ночной мотылёк, летит на каждый хороший вопрос",
  orbit: "Маленькая планета, на которой работа не стоит",
  axo: "Любопытный аксолотль, рад каждой новой мысли",
};

const programName = (program: string) => {
  const name = program.replace(/\.exe$/i, "");
  return name.charAt(0).toUpperCase() + name.slice(1);
};

type Places = Awaited<ReturnType<typeof api.handsPlaces>>;
function WorkPlaces() {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const [places, setPlaces] = useState<Places | null>(null);
  useEffect(() => {
    let current = true;
    const load = () =>
      void api.handsPlaces().then(
        (found) => {
          if (current) setPlaces(found);
        },
        () => {},
      );
    load();
    window.addEventListener("focus", load);
    return () => {
      current = false;
      window.removeEventListener("focus", load);
    };
  }, []);
  if (!places) return null;
  const { only, running } = places;
  const keep = (next: readonly string[] | null) => {
    setPlaces({ ...places, only: next });
    api.keepHandsTo(next).catch((error: unknown) => {
      setPlaces(places);
      report(error);
    });
  };
  const where = t("Where it can work", "Где может работать");
  const free = running.filter((name) => !only?.includes(name));
  return (
    <>
      <Setting
        id="pet-where"
        label={where}
        note={
          only &&
          t(
            "Other windows stay hidden from the pet, on pictures too",
            "Остальные окна питомец не видит, на снимках тоже",
          )
        }
      >
        <Select
          label={where}
          value={only ? "chosen" : "all"}
          options={[
            { id: "all", label: t("In any program", "В любой программе") },
            {
              id: "chosen",
              label: t("Only in chosen ones", "Только в выбранных"),
            },
          ]}
          onChange={(value) => keep(value === "all" ? null : [])}
        />
      </Setting>
      {only?.map((name) => (
        <Setting key={name} label={programName(name)}>
          <IconButton
            icon="close"
            label={t(
              `Remove ${programName(name)}`,
              `Убрать ${programName(name)}`,
            )}
            onClick={() => keep(only.filter((item) => item !== name))}
          />
        </Setting>
      ))}
      {only && (
        <Setting
          label={
            only.length
              ? t("One more program", "Ещё программа")
              : t("No programs chosen yet", "Программы пока не выбраны")
          }
          note={t(
            "Open the program first, then it appears in the list",
            "Сначала откройте программу, и она появится в списке",
          )}
        >
          <Menu
            className="gx-button"
            label={t("Add a program", "Добавить программу")}
            disabled={!free.length}
            trigger={t("Add", "Добавить")}
            items={free.map((name) => ({
              label: programName(name),
              onSelect: () => keep([...only, name]),
            }))}
          />
        </Setting>
      )}
    </>
  );
}

function SavedTasks() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const saved = useSavedTasks();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [timing, setTiming] = useState<string | null>(null);
  const summary = useScheduleSummary();
  const item = saved.find(({ id }) => id === renaming);
  const timed = saved.find(({ id }) => id === timing);
  if (!saved.length) return null;
  return (
    <Section
      title={t("Saved tasks", "Сохранённые задачи")}
      note={t(
        "Start them from the pet's menu or on a schedule. A schedule works while the computer is on, unlocked and the pet is shown.",
        "Запускаются из меню питомца или по расписанию. Расписание работает, пока компьютер включён, экран разблокирован и питомец показан.",
      )}
    >
      {saved.map((task) => (
        <Setting
          key={task.id}
          id={task === saved[0] ? "pet-tasks" : undefined}
          label={task.name}
          note={
            task.when
              ? summary(task.when)
              : task.message === task.name
                ? undefined
                : task.message
          }
        >
          <span className="gx-value">
            {task.mode === "do" && (
              <IconButton
                icon="clock"
                label={t(`Schedule ${task.name}`, `Расписание: ${task.name}`)}
                aria-pressed={task.when !== null}
                onClick={() => setTiming(task.id)}
              />
            )}
            <IconButton
              icon="pencil"
              label={t(`Rename ${task.name}`, `Переименовать ${task.name}`)}
              onClick={() => setRenaming(task.id)}
            />
            <IconButton
              icon="trash"
              label={t(`Delete ${task.name}`, `Удалить ${task.name}`)}
              onClick={() => {
                changeSavedTasks((list) =>
                  list.filter(({ id }) => id !== task.id),
                );
                notify(t("Task deleted", "Задача удалена"), {
                  action: {
                    label: t("Undo", "Отменить"),
                    run: () => changeSavedTasks(() => saved),
                  },
                });
              }}
            />
          </span>
        </Setting>
      ))}
      {timed && (
        <PetSchedule
          name={timed.name}
          value={timed.when}
          onSave={(when) =>
            changeSavedTasks((list) =>
              list.map((task) =>
                task.id === timed.id ? scheduled(task, when, Date.now()) : task,
              ),
            )
          }
          onClose={() => setTiming(null)}
        />
      )}
      {item && (
        <NameDialog
          title={t("Rename the task", "Переименовать задачу")}
          value={item.name}
          onSave={(name) =>
            changeSavedTasks((list) =>
              list.map((task) =>
                task.id === item.id ? { ...task, name } : task,
              ),
            )
          }
          onClose={() => setRenaming(null)}
        />
      )}
    </Section>
  );
}

function TalkKey({ available }: { available: boolean }) {
  const { t } = usePreferences();
  const { state } = useDesktop();
  const save = useSaveDesktop();
  if (!state) return null;
  const { prefs, refused } = state;
  const label = t("Talk by holding keys", "Говорить, удерживая клавиши");
  return (
    <>
      <Setting
        id="pet-talk"
        label={label}
        note={t(
          "Hold, say it, let go. The pet answers or does the task",
          "Зажмите, скажите, отпустите. Питомец ответит или сделает задачу",
        )}
      >
        <Switch
          label={label}
          checked={prefs.talk}
          disabled={!available}
          onChange={(talk) => save({ talk })}
        />
      </Setting>
      {prefs.talk && available && (
        <GlobalKey
          label={label}
          field="talkKey"
          prefs={prefs}
          refused={refused.includes("talk")}
          onSave={save}
        />
      )}
    </>
  );
}

export function Pets() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const { models } = useWorkspace();
  const pet = usePetSettings();
  const [model, setModel] = useState(petModel);
  const [screen, setScreen] = useState(petOffersScreen);
  const [hands, setHands] = useState(false);
  useEffect(() => {
    void api.handsAllowed().then(setHands, () => {});
  }, []);
  const control = t(
    "Let the pet control the computer",
    "Разрешить питомцу управлять компьютером",
  );
  const allow = (on: boolean) =>
    void api
      .allowHands(on, t("en", "ru") === "ru")
      .then(setHands, (error) =>
        notify(
          error === "access"
            ? t(
                "Allow Genyxo in System Settings → Privacy & Security: Accessibility and Screen Recording. Then restart Genyxo.",
                "Разрешите Genyxo в «Настройки → Конфиденциальность и безопасность»: «Универсальный доступ» и «Запись экрана». Затем перезапустите Genyxo.",
              )
            : t("This did not turn on.", "Не удалось включить."),
          { tone: "error" },
        ),
      );
  const show = t("Show the pet", "Показывать питомца");
  const size = t("Pet size", "Размер питомца");
  const which = t("Model for the pet", "Модель питомца");
  const offer = t(
    "Offer a picture when I mention the screen",
    "Предлагать снимок, когда я говорю об экране",
  );
  const choose = t("Choose your pet", "Выберите питомца");
  return (
    <>
      <Section>
        <Setting
          id="pet-on"
          label={show}
          note={t(
            "Lives on top of all windows. Click to talk, drag or throw it anywhere",
            "Живёт поверх всех окон. Нажмите, чтобы поговорить, перетащите или бросьте куда угодно",
          )}
        >
          <Switch
            label={show}
            checked={pet.enabled}
            onChange={(enabled) => updatePetSettings({ enabled })}
          />
        </Setting>
        <Setting id="pet-size" label={size}>
          <Slider
            label={size}
            value={pet.size}
            min={96}
            max={200}
            step={4}
            onChange={(value) => updatePetSettings({ size: value })}
          />
        </Setting>
      </Section>
      <Section title={choose}>
        <div
          className="gx-pets"
          data-setting="pet-who"
          role="radiogroup"
          aria-label={choose}
        >
          {PETS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={pet.id === item.id}
              style={{ "--by": item.accent } as CSSProperties}
              onClick={() => updatePetSettings({ id: item.id, enabled: true })}
            >
              <span
                className="gx-pet-face"
                aria-hidden="true"
                style={
                  {
                    width: wide,
                    height: HIGH,
                    backgroundImage: `url(${petArt[item.id]})`,
                    backgroundSize: `${wide * 8}px auto`,
                    "--walk": `${-wide * 8}px`,
                  } as CSSProperties
                }
              />
              <strong>{item.name}</strong>
              <small>{t(item.description, about[item.id] ?? "")}</small>
              <Icon name="check" />
            </button>
          ))}
        </div>
      </Section>
      <Section
        title={t("Computer control", "Управление компьютером")}
        note={t(
          "Works only during a task you start. Screen pictures go to the model and stay in the conversation, and every step uses credits. The pet asks before sending, buying, deleting or installing. Esc or a mouse move stops it.",
          "Работает только во время задачи, которую вы начали. Снимки экрана уходят модели и остаются в разговоре, каждый шаг тратит кредиты. Перед отправкой, покупкой, удалением и установкой питомец спрашивает. Остановить: Esc или движение мышью.",
        )}
      >
        <Setting id="pet-hands" label={control}>
          <Switch label={control} checked={hands} onChange={allow} />
        </Setting>
        {hands && <WorkPlaces />}
      </Section>
      <SavedTasks />
      <Section
        title={t("Conversation", "Разговор")}
        note={t(
          "Outside computer control, the pet sees the screen only when you choose a window or area and confirm the picture. Pictures are not saved on the computer.",
          "Без управления компьютером питомец видит экран, только когда вы выбрали окно или область и подтвердили снимок. На компьютере снимки не сохраняются.",
        )}
      >
        <Setting id="pet-model" label={which}>
          <Select
            label={which}
            value={model}
            options={[
              { id: "auto", label: t("Auto", "Авто") },
              ...(models?.items
                .filter(({ id }) => id !== models.auto)
                .map(({ id, label }) => ({ id, label })) ?? []),
              ...(model !== "auto" &&
              !models?.items.some(({ id }) => id === model)
                ? [{ id: model, label: model }]
                : []),
            ]}
            onChange={(id) => {
              savePetModel(id);
              setModel(id);
            }}
          />
        </Setting>
        <TalkKey available={pet.enabled} />
        <Setting id="pet-screen" label={offer}>
          <Switch
            label={offer}
            checked={screen}
            onChange={(on) => {
              savePetOffersScreen(on);
              setScreen(on);
            }}
          />
        </Setting>
      </Section>
      <Button
        tone="plain"
        icon="undo"
        className="gx-set-reset"
        onClick={() =>
          updatePetSettings({
            x: DEFAULT_PET.x,
            y: DEFAULT_PET.y,
            size: DEFAULT_PET.size,
          })
        }
      >
        {t("Return the pet to its place", "Вернуть питомца на место")}
      </Button>
    </>
  );
}

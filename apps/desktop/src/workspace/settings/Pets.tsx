import { useState, type CSSProperties } from "react";
import {
  DEFAULT_PET,
  PET_CELL,
  PETS,
  updatePetSettings,
} from "@/shared/lib/pets";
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
import { Button, Icon, Switch } from "../ui";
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

export function Pets() {
  const { t } = usePreferences();
  const { models } = useWorkspace();
  const pet = usePetSettings();
  const [model, setModel] = useState(petModel);
  const [screen, setScreen] = useState(petOffersScreen);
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
        title={t("Conversation", "Разговор")}
        note={t(
          "The pet sees the screen only when you choose a window or area and confirm the picture. Pictures are not saved on the computer.",
          "Питомец видит экран, только когда вы выбрали окно или область и подтвердили снимок. На компьютере снимки не сохраняются.",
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

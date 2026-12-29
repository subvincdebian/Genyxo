import { useCallback, useState, type ReactNode } from "react";
import { api } from "./api";
import { usePreferences } from "./preferences-context";
import { Button, Icon, IconButton, useFeedback, type IconName } from "./ui";
import { useRemote } from "./use-remote";
import {
  LONGEST_ABOUT,
  instructionsOf,
  pickExamples,
  readWelcome,
  welcomeKey,
  type Topic,
  type Welcome as Saved,
} from "./welcome-answers";

type Length = "short" | "full";

function useExamples(): Readonly<Record<Topic, readonly string[]>> {
  const { t } = usePreferences();
  return {
    writing: [
      t(
        "Write a polite email asking to move our meeting to Friday",
        "Напиши вежливое письмо с просьбой перенести встречу на пятницу",
      ),
      t(
        "Rewrite my text so it is simpler and shorter",
        "Перепиши мой текст проще и короче",
      ),
      t(
        "Turn my notes into a clear article outline",
        "Сделай из моих заметок понятный план статьи",
      ),
    ],
    work: [
      t(
        "Make a monthly expense table with totals and a chart",
        "Составь таблицу расходов на месяц с итогами и графиком",
      ),
      t(
        "Make a six-slide presentation about my product",
        "Сделай презентацию о моём продукте на шесть слайдов",
      ),
      t(
        "Compare two offers and say which one is better value",
        "Сравни два предложения и скажи, какое выгоднее",
      ),
    ],
    code: [
      t(
        "Make a simple page with a sign-up form",
        "Сделай простую страницу с формой записи",
      ),
      t(
        "Explain what my code does and find mistakes in it",
        "Объясни, что делает мой код, и найди в нём ошибки",
      ),
      t(
        "Write a script that renames photos by the date they were taken",
        "Напиши скрипт, который переименует фото по дате съёмки",
      ),
    ],
    study: [
      t(
        "Explain the theory of relativity in simple words",
        "Объясни теорию относительности простыми словами",
      ),
      t(
        "Make a two-week exam study plan",
        "Составь план подготовки к экзамену на две недели",
      ),
      t(
        "Test me: ask five questions about European history",
        "Проверь меня: задай пять вопросов по истории Европы",
      ),
    ],
    images: [
      t(
        "Draw a minimalist logo for a coffee shop",
        "Нарисуй минималистичный логотип для кофейни",
      ),
      t(
        "Make a cover for a post about a trip to the mountains",
        "Сделай обложку для поста о поездке в горы",
      ),
      t(
        "Suggest five ideas for decorating a child's room",
        "Предложи пять идей для оформления детской",
      ),
    ],
  };
}

function Question({
  title,
  step,
  onClose,
  children,
}: {
  title: string;
  step: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = usePreferences();
  return (
    <section key={step} className="gx-hello" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <small>{t("{n} of 3", "{n} из 3").replace("{n}", String(step))}</small>
        <IconButton
          icon="close"
          label={t("Skip all questions", "Пропустить все вопросы")}
          onClick={onClose}
        />
      </header>
      {children}
    </section>
  );
}

export function Welcome({ onExample }: { onExample: (text: string) => void }) {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const [saved, setSaved] = useState<Saved>(() =>
    readWelcome(localStorage.getItem(welcomeKey)),
  );
  const [step, setStep] = useState(1);
  const [topic, setTopic] = useState<Topic | null>(null);
  const [length, setLength] = useState<Length | null>(null);
  const [about, setAbout] = useState("");
  const load = useCallback(() => api.preferences(), []);
  const known = useRemote(load);
  const examples = useExamples();
  const keep = (next: Saved) => {
    localStorage.setItem(welcomeKey, JSON.stringify(next));
    setSaved(next);
  };
  if (saved.step === "closed" || (saved.step === "ask" && !known.data))
    return null;
  if (saved.step === "examples" || known.data?.customInstructions.trim())
    return (
      <section className="gx-hello" aria-label={t("Examples", "Примеры")}>
        <header>
          <h2>{t("Try one of these", "Попробуйте начать с этого")}</h2>
          <IconButton
            icon="close"
            label={t("Hide the examples", "Скрыть примеры")}
            onClick={() => keep({ ...saved, step: "closed" })}
          />
        </header>
        <div className="gx-hello-list">
          {pickExamples(examples, saved.topic).map((text) => (
            <button key={text} type="button" onClick={() => onExample(text)}>
              {text}
              <Icon name="forward" />
            </button>
          ))}
        </div>
      </section>
    );

  const names: Readonly<Record<Topic, readonly [string, IconName]>> = {
    writing: [t("Writing", "Тексты"), "pencil"],
    work: [t("Tables and slides", "Таблицы и презентации"), "table"],
    code: [t("Code", "Код"), "code"],
    study: [t("Studying", "Учёба"), "bulb"],
    images: [t("Images", "Картинки"), "image"],
  };
  const finish = (words: string) => {
    keep({ step: "examples", topic });
    const customInstructions = instructionsOf([
      topic
        ? t(
            "I mostly use Genyxo for: {topic}.",
            "Чаще всего мне нужны: {topic}.",
          ).replace("{topic}", names[topic][0].toLowerCase())
        : "",
      length === "short"
        ? t("Answer briefly and to the point.", "Отвечай коротко и по делу.")
        : length === "full"
          ? t(
              "Answer in detail, with explanations and examples.",
              "Отвечай подробно, с пояснениями и примерами.",
            )
          : "",
      words.trim() &&
        t("About me: {text}", "Обо мне: {text}").replace("{text}", () =>
          words.trim(),
        ),
    ]);
    if (customInstructions)
      void api.savePreferences({ customInstructions }).catch(report);
  };
  const close = () => keep({ step: "closed", topic: null });
  const skip = (next: () => void) => (
    <Button tone="plain" onClick={next}>
      {t("Skip", "Пропустить")}
    </Button>
  );
  if (step === 1)
    return (
      <Question
        step={1}
        title={t("What do you need most often?", "Что вам нужно чаще всего?")}
        onClose={close}
      >
        <div className="gx-hello-chips">
          {(Object.keys(names) as Topic[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTopic(id);
                setStep(2);
              }}
            >
              <Icon name={names[id][1]} />
              {names[id][0]}
            </button>
          ))}
          {skip(() => setStep(2))}
        </div>
      </Question>
    );
  if (step === 2)
    return (
      <Question
        step={2}
        title={t("How should I answer?", "Как вам отвечать?")}
        onClose={close}
      >
        <div className="gx-hello-chips">
          {(
            [
              ["short", t("Briefly", "Коротко")],
              ["full", t("In detail", "Подробно")],
            ] as const
          ).map(([id, name]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setLength(id);
                setStep(3);
              }}
            >
              {name}
            </button>
          ))}
          {skip(() => setStep(3))}
        </div>
      </Question>
    );
  return (
    <Question
      step={3}
      title={t("What should I know about you?", "Что мне знать о вас?")}
      onClose={close}
    >
      <form
        className="gx-hello-form"
        onSubmit={(event) => {
          event.preventDefault();
          finish(about);
        }}
      >
        <input
          autoFocus
          className="gx-input"
          maxLength={LONGEST_ABOUT}
          value={about}
          aria-label={t("About you", "О вас")}
          placeholder={t(
            "For example: I teach maths at a school",
            "Например: преподаю математику в школе",
          )}
          onChange={(event) => setAbout(event.target.value)}
        />
        {about.trim() ? (
          <Button type="submit" tone="primary">
            {t("Done", "Готово")}
          </Button>
        ) : (
          skip(() => finish(""))
        )}
      </form>
      <p>
        {t(
          "Your answers become instructions for Genyxo. You can change them in Settings → Personalization.",
          "Ответы станут инструкциями для Genyxo. Изменить их можно в «Настройки → Персонализация».",
        )}
      </p>
    </Question>
  );
}

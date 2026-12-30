import { useEffect, useId, useState } from "react";
import { api } from "./api";
import { artifacts, chats, useWorkspace } from "./app-context";
import { Failure, readFailure } from "./contracts";
import { Waveform } from "./DictationBar";
import { meeting, useMeeting } from "./meeting-recorder";
import {
  meetingDocument,
  timeText,
  transcript,
  type SavedMeeting,
  type Summary,
} from "./meeting-notes";
import { useMicrophoneProblem } from "./microphone-problem";
import { usePreferences } from "./preferences-context";
import { fileTab, sides } from "./side-instance";
import { Button, Dialog, Icon, IconButton, Switch, useFeedback } from "./ui";
import { startFailure } from "./use-dictation";

const choiceKey = "genyxo.desktop.meeting-sources.v1";
function savedChoice() {
  const [microphone, computer] = (
    localStorage.getItem(choiceKey) ?? "1,1"
  ).split(",");
  return { microphone: microphone !== "0", computer: computer !== "0" };
}

export function MeetingDialog({ onClose }: { onClose: () => void }) {
  const { t, locale } = usePreferences();
  const { credits } = useWorkspace();
  const { notify, report } = useFeedback();
  const microphoneProblem = useMicrophoneProblem();
  const [sources, setSources] = useState(savedChoice);
  const microphone = t("Your microphone", "Ваш микрофон");
  const computer = t("Sound of the computer", "Звук компьютера");
  const start = () => {
    localStorage.setItem(
      choiceKey,
      [sources.microphone, sources.computer].map(Number).join(),
    );
    void meeting.start(sources).catch((error: unknown) => {
      if (error === "screen-access")
        notify(
          t(
            "Allow Genyxo in System Settings → Privacy & Security → Screen & System Audio Recording, then start again.",
            "Разрешите Genyxo в «Настройки → Конфиденциальность и безопасность → Запись экрана и системного звука» и начните снова.",
          ),
          { tone: "error" },
        );
      else if (error === "no-sound")
        notify(
          t(
            "The computer has no sound output to record. Turn it off and record only the microphone.",
            "На компьютере нет вывода звука для записи. Выключите его и записывайте только микрофон.",
          ),
          { tone: "error" },
        );
      else if (error instanceof DOMException)
        notify(microphoneProblem(startFailure(error)), { tone: "error" });
      else report(error);
    });
  };
  return (
    <Dialog
      title={t("Record a meeting", "Записать встречу")}
      className="gx-meeting-start"
      onClose={onClose}
    >
      {(close) => (
        <>
          <p className="gx-dialog-text">
            {t(
              "Genyxo writes down what is said, then makes a document with a summary and a to-do list. The sound itself is not kept.",
              "Genyxo запишет разговор текстом, а в конце сделает документ с итогом и списком дел. Сам звук не сохраняется.",
            )}
          </p>
          <label>
            <Icon name="mic" />
            <span>{microphone}</span>
            <Switch
              label={microphone}
              checked={sources.microphone}
              onChange={(on) =>
                setSources((now) => ({ ...now, microphone: on }))
              }
            />
          </label>
          <label>
            <Icon name="sound" />
            <span>
              {computer}
              <small>
                {t("Voices from a video call", "Голоса из видеозвонка")}
              </small>
            </span>
            <Switch
              label={computer}
              checked={sources.computer}
              onChange={(on) => setSources((now) => ({ ...now, computer: on }))}
            />
          </label>
          <ul>
            <li>
              {t(
                "1 credit per minute of speech. Silence and the summary are free.",
                "1 кредит за минуту речи. Тишина и итог бесплатны.",
              )}
              {credits !== null &&
                ` ${t(`You have ${Math.floor(credits).toLocaleString(locale)}.`, `У вас ${Math.floor(credits).toLocaleString(locale)}.`)}`}
            </li>
            <li>
              {t(
                "Tell the participants that you are recording. In many countries this is required by law.",
                "Предупредите участников о записи. Во многих странах этого требует закон.",
              )}
            </li>
          </ul>
          <div className="gx-dialog-actions">
            <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
            <Button
              tone="primary"
              data-autofocus
              disabled={!sources.microphone && !sources.computer}
              onClick={() => {
                close();
                start();
              }}
            >
              {t("Start recording", "Начать запись")}
            </Button>
          </div>
        </>
      )}
    </Dialog>
  );
}

export function MeetingBar() {
  const { t, lang, locale } = usePreferences();
  const { navigate, refreshProfile } = useWorkspace();
  const { notify, report, confirm } = useFeedback();
  const view = useMeeting();
  const [open, setOpen] = useState(false);
  const list = useId();
  const { phase, seconds, lines, waiting, problem } = view;
  useEffect(() => meeting.restore(), []);
  useEffect(() => {
    if (!open) return;
    const box = document.getElementById(list);
    if (box) box.scrollTop = box.scrollHeight;
  }, [list, lines.length, open]);
  if (phase === "off") return null;

  async function write(saved: SavedMeeting) {
    let summary: Summary | null = null;
    try {
      summary = await api.meetingSummary(transcript(saved.lines), lang);
    } catch {
      notify(
        t(
          "The summary did not work out, so the document has only the transcript. Ask for a summary in the chat.",
          "Итог составить не вышло, в документе только расшифровка. Попросите итог в чате.",
        ),
      );
    }
    const at = new Date(saved.started);
    const day = at.toLocaleDateString(locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    const hour = at.toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
    });
    const title = t(`Meeting on ${day}`, `Встреча ${day}`);
    const content = meetingDocument(
      saved,
      summary,
      {
        title,
        tasks: t("To do", "Что сделать"),
        decisions: t("Decisions", "Решения"),
        points: t("What was discussed", "О чём говорили"),
        transcript: t("Transcript", "Расшифровка"),
      },
      `${day}, ${hour} · ${timeText(saved.seconds)}`,
    );
    const key = chats.create(null);
    const file = artifacts.create("doc", key);
    artifacts.edit(file, { title: summary?.title || title, content }, true);
    await artifacts.flush(file);
    const kept = artifacts.get(file);
    if (kept?.saving !== "saved") throw new Failure(kept?.problem ?? "offline");
    navigate({ page: "chat", key });
    sides.reveal(key, fileTab(file));
  }

  async function finish() {
    setOpen(false);
    const saved = await meeting.finish();
    void refreshProfile();
    const short = meeting.snapshot().problem === "credits";
    if (short) report(new Failure("credits"));
    if (!saved) {
      if (!short)
        notify(
          t(
            "No speech was heard, so there is nothing to save.",
            "Речи не было слышно, сохранять нечего.",
          ),
        );
      meeting.clear();
      return;
    }
    try {
      await write(saved);
      meeting.clear();
    } catch (error) {
      report(readFailure(error));
      meeting.leave();
    }
  }

  const drop = () =>
    confirm({
      title: t("Delete the recording?", "Удалить запись?"),
      text: t(
        "The text of this meeting will be lost.",
        "Текст этой встречи пропадёт.",
      ),
      action: t("Delete", "Удалить"),
      onConfirm: () => meeting.clear(),
    });

  const trouble =
    problem === "offline" || problem === "server" || problem === "busy"
      ? t(
          "No connection. The recording goes on, the text will appear later.",
          "Нет связи. Запись продолжается, текст появится позже.",
        )
      : problem === "credits"
        ? t(
            "Credits have run out. Top up and continue, or finish now.",
            "Кредиты закончились. Пополните и продолжите или завершите сейчас.",
          )
        : problem === "microphone-lost"
          ? t("The microphone was disconnected.", "Микрофон отключился.")
          : null;
  const live = phase === "recording" || phase === "paused";
  const status = {
    left: t("Unfinished recording", "Незаконченная запись"),
    starting: t("Starting", "Запускаю"),
    recording: t("Recording", "Идёт запись"),
    paused: t("Paused", "Пауза"),
    finishing: waiting
      ? t(`Finishing the text: ${waiting}`, `Дописываю текст: ${waiting}`)
      : t("Writing the summary", "Составляю итог"),
  }[phase];
  return (
    <section
      className="gx-meeting"
      data-phase={phase}
      data-open={open}
      aria-label={t("Meeting recording", "Запись встречи")}
    >
      <div>
        <button
          type="button"
          className="gx-meeting-state"
          aria-expanded={open}
          aria-controls={list}
          title={open ? t("Hide the text", "Скрыть текст") : status}
          onClick={() => setOpen((value) => !value)}
        >
          <i />
          <span role="status">{live ? timeText(seconds) : status}</span>
          {phase === "recording" && <Waveform meter={meeting.meter} />}
        </button>
        {phase === "recording" && (
          <IconButton
            icon="pause"
            label={t("Pause", "Пауза")}
            onClick={() => meeting.pause()}
          />
        )}
        {phase === "paused" && (
          <IconButton
            icon="play"
            label={t("Continue", "Продолжить")}
            onClick={() => meeting.resume()}
          />
        )}
        {phase === "left" && (
          <IconButton
            icon="trash"
            label={t("Delete the recording", "Удалить запись")}
            onClick={drop}
          />
        )}
        {(live || phase === "left") && (
          <Button onClick={() => void finish()}>
            {phase === "left"
              ? t("Make a document", "Сделать документ")
              : t("Finish", "Завершить")}
          </Button>
        )}
        {phase === "finishing" && waiting > 0 && trouble && (
          <Button onClick={() => meeting.skipWaiting()}>
            {t("Do not wait", "Не ждать")}
          </Button>
        )}
      </div>
      {trouble && <p role="alert">{trouble}</p>}
      <div className="gx-meeting-text" inert={!open}>
        <div>
          <div id={list} tabIndex={0}>
            {lines.map(({ at, text }) => (
              <p key={at}>
                <time>{timeText(at)}</time>
                {text}
              </p>
            ))}
            {!lines.length && (
              <p>
                {t(
                  "The text appears here about once a minute.",
                  "Текст появляется здесь примерно раз в минуту.",
                )}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

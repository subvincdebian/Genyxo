import { useEffect, useState } from "react";
import { api } from "./api";
import { useWorkspace, type SkillScope } from "./app-context";
import { byName, filterGroup, includesText } from "./catalog-filters";
import type { Skill } from "./contracts";
import { CatalogHead, EditorDialog, SectionTitle, Tabs } from "./plugin-tools";
import { usePreferences } from "./preferences-context";
import { RemoteProblem } from "./RemoteProblem";
import {
  GithubSkillDialog,
  InstalledSkills,
  RecommendedSkills,
  SkillDialog,
  SkillDirectory,
  type SkillTarget,
} from "./SkillDirectory";
import {
  Dialog,
  Empty,
  FilterMenu,
  Icon,
  Loading,
  Menu,
  NoMatches,
  Problem,
  SearchField,
  useFeedback,
  type MenuEntry,
} from "./ui";
import { usePins } from "./use-pins";
import { useKept } from "./use-kept";
import { useRemote } from "./use-remote";

function SkillEditor({
  skill,
  onClose,
  onSaved,
}: {
  skill: Skill | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = usePreferences();
  const [name, setName] = useState(skill?.name ?? "");
  const [description, setDescription] = useState(skill?.description ?? "");
  const [instructions, setInstructions] = useState(skill?.instructions ?? "");
  return (
    <EditorDialog
      title={
        skill ? t("Edit skill", "Изменить навык") : t("New skill", "Новый навык")
      }
      ready={Boolean(name.trim() && instructions.trim())}
      save={() =>
        api.saveSkill({
          ...(skill ? { id: skill.id } : {}),
          name: name.trim(),
          description: description.trim(),
          instructions: instructions.trim(),
        })
      }
      onClose={onClose}
      onSaved={onSaved}
    >
      <label className="gx-field">
        <span>{t("Name", "Название")}</span>
        <input
          className="gx-input"
          data-autofocus
          value={name}
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="gx-field">
        <span>{t("Description", "Описание")}</span>
        <input
          className="gx-input"
          value={description}
          maxLength={500}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <label className="gx-field">
        <span>{t("Instructions", "Инструкции")}</span>
        <textarea
          className="gx-input"
          rows={8}
          value={instructions}
          maxLength={12_000}
          onChange={(event) => setInstructions(event.target.value)}
        />
      </label>
      <p className="gx-note">
        {t(
          "Chats that already use the skill keep its earlier version.",
          "Чаты, где навык уже включён, сохранят прежнюю версию.",
        )}
      </p>
    </EditorDialog>
  );
}

function UseSkill({ skill, onClose }: { skill: Skill; onClose: () => void }) {
  const { t } = usePreferences();
  const { projects, prepareChat } = useWorkspace();
  const start = (projectId: number | null) =>
    prepareChat({ skill: { id: skill.id, name: skill.name }, projectId });
  return (
    <Dialog title={skill.name} className="is-small" onClose={onClose}>
      {(close) => (
        <>
          <p className="gx-dialog-text">
            {t(
              "Where should Genyxo use this skill? Nothing is sent until you write a message.",
              "Где применить навык? Ничего не отправится, пока вы не напишете сообщение.",
            )}
          </p>
          <div className="px-targets">
            <button
              type="button"
              className="gx-item"
              data-autofocus
              onClick={() => {
                close();
                start(null);
              }}
            >
              <Icon name="compose" />
              <span className="gx-item-label">{t("New chat", "Новый чат")}</span>
            </button>
            {projects?.filter((item) => !item.archived).map((project) => (
              <button
                key={project.id}
                type="button"
                className="gx-item"
                onClick={() => {
                  close();
                  start(project.id);
                }}
              >
                <Icon name="folder" />
                <span className="gx-item-label">{project.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </Dialog>
  );
}

function useInstalledSkills() {
  const { report } = useFeedback();
  const installed = useRemote(api.installedSkills);

  async function toggle(id: string, enabled: boolean) {
    const mark = (value: boolean) =>
      installed.change((page) => ({
        ...page,
        items: page.items.map((skill) =>
          skill.id === id ? { ...skill, enabled: value } : skill,
        ),
      }));
    mark(enabled);
    try {
      await api.enableSkill(id, enabled);
      return true;
    } catch (failure) {
      mark(!enabled);
      report(failure);
      return false;
    }
  }

  return { installed, toggle };
}

export function SkillsPreview({ query }: { query: string }) {
  const { t } = usePreferences();
  const { navigate } = useWorkspace();
  const { installed, toggle } = useInstalledSkills();
  const pins = usePins("skill");
  const [opened, setOpened] = useState<SkillTarget | null>(null);
  const [search, setSearch] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const catalog = installed.data?.items ?? [];
  const mine = pins.first(catalog, (skill) => skill.id).slice(0, 4);
  const added = new Set(catalog.map((skill) => skill.id));
  const more = () => navigate({ page: "plugins", tab: "skills" });
  return (
    <>
      {(search.length > 1 || mine.length > 0) && <section className="px-section">
        <SectionTitle onOpen={more}>
          {t("Skills", "Навыки")}
        </SectionTitle>
        {search.length > 1 ? (
          <SkillDirectory
            key={search}
            view="popular"
            query={search}
            added={added}
            onOpen={setOpened}
          />
        ) : (
          <InstalledSkills
            skills={mine}
            pins={pins}
            onOpen={setOpened}
            onToggle={(id, enabled) => void toggle(id, enabled)}
          />
        )}
      </section>}
      {search.length < 2 && installed.data && (
        <RecommendedSkills
          added={added}
          onOpen={setOpened}
          onMore={mine.length ? undefined : more}
        />
      )}
      {opened && (
        <SkillDialog
          key={opened.id}
          target={opened}
          onClose={() => setOpened(null)}
          onChanged={installed.reload}
          onToggle={toggle}
        />
      )}
    </>
  );
}

export function SkillsCatalog({ scope }: { scope: SkillScope }) {
  const { t } = usePreferences();
  const { navigate } = useWorkspace();
  const { confirm, notify, report } = useFeedback();
  const { data, error, reload } = useRemote(api.skills);
  const { installed, toggle } = useInstalledSkills();
  const pins = usePins("skill");
  const [query, setQuery] = useKept("skills.query", "");
  const [search, setSearch] = useState(query.trim());
  const [editing, setEditing] = useState<Skill | "new" | null>(null);
  const [using, setUsing] = useState<Skill | null>(null);
  const [github, setGithub] = useState(false);
  const [opened, setOpened] = useState<SkillTarget | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const [state, setState] = useKept<"all" | "on" | "off">("skills.state", "all");
  const [sort, setSort] = useKept<"date" | "name">("skills.sort", "date");
  const needle = query.trim().toLowerCase();
  const matches = (skill: { name: string; description: string }) =>
    includesText(needle, skill.name, skill.description);
  const ordered = <T extends Readonly<{ name: string }>>(list: readonly T[]) =>
    sort === "name" ? [...list].sort(byName((item) => item.name)) : list;
  const catalog = installed.data?.items ?? [];
  const own = state === "all" ? (data?.items ?? []) : [];
  const groups = [
    {
      title: t("Created by you", "Созданные вами"),
      items: pins.first(
        ordered(own.filter((skill) => !skill.shared && matches(skill))),
        (skill) => skill.id,
      ),
    },
    {
      title: t("By Genyxo", "От Genyxo"),
      items: pins.first(
        ordered(own.filter((skill) => skill.shared && matches(skill))),
        (skill) => skill.id,
      ),
    },
  ];
  const mine = pins.first(
    ordered(
      catalog.filter(
        (skill) =>
          (state === "all" || skill.enabled === (state === "on")) &&
          matches(skill),
      ),
    ),
    (skill) => skill.id,
  );
  const found = mine.length + groups.flatMap((group) => group.items).length;
  const show = (value: SkillScope) =>
    navigate({ page: "plugins", tab: "skills", scope: value });

  async function change(work: () => Promise<unknown>, done: string) {
    try {
      await work();
      notify(done);
      await reload();
    } catch (failure) {
      report(failure, () => void change(work, done));
    }
  }
  const actions = (skill: Skill): readonly MenuEntry[] => [
    {
      label: pins.has(skill.id) ? t("Unpin", "Открепить") : t("Pin", "Закрепить"),
      icon: "pin",
      onSelect: () => pins.toggle(skill.id, !pins.has(skill.id)),
    },
    ...(skill.shared
      ? []
      : [
          {
            label: t("Edit", "Изменить"),
            icon: "pencil",
            onSelect: () => setEditing(skill),
          } as const,
        ]),
    {
      label: t("Duplicate", "Создать копию"),
      icon: "copy",
      onSelect: () =>
        void change(
          () =>
            api.saveSkill({
              name: `${skill.name.slice(0, 90)} ${t("copy", "копия")}`,
              description: skill.description,
              instructions: skill.instructions,
              ...(skill.model ? { model: skill.model } : {}),
            }),
          t("Saved to your collection", "Сохранено в вашу коллекцию"),
        ).then(() => show("personal")),
    },
    ...(skill.shared
      ? []
      : [
          "-" as const,
          {
            label: t("Delete", "Удалить"),
            icon: "trash",
            danger: true,
            onSelect: () =>
              confirm({
                title: t("Delete skill?", "Удалить навык?"),
                text: t(
                  `“${skill.name}” will be deleted. This cannot be undone.`,
                  `Навык «${skill.name}» будет удалён. Отменить это нельзя.`,
                ),
                action: t("Delete", "Удалить"),
                onConfirm: () =>
                  void change(
                    () => api.deleteSkill(skill.id),
                    t("Skill deleted", "Навык удалён"),
                  ),
              }),
          } as const,
        ]),
  ];

  return (
    <>
      <CatalogHead tab="skills">
        <Menu
          className="gx-button is-primary"
          label={t("Add", "Добавить")}
          trigger={
            <>
              {t("Add", "Добавить")}
              <Icon name="down" />
            </>
          }
          items={[
            {
              label: t("Add from GitHub", "Добавить с GitHub"),
              icon: "external",
              onSelect: () => setGithub(true),
            },
            {
              label: t("New skill", "Новый навык"),
              icon: "pencil",
              onSelect: () => setEditing("new"),
            },
          ]}
        />
      </CatalogHead>
      <div className="px-hero">
        <h1>{t("Skills", "Навыки")}</h1>
        <p>
          {t(
            "Ready know-how from around the world. Genyxo opens the right skill by itself",
            "Готовые умения со всего мира. Genyxo сам открывает нужный навык",
          )}
        </p>
      </div>
      <div className="px-find">
        <SearchField
          value={query}
          label={t("Search skills", "Поиск навыков")}
          onChange={setQuery}
        />
        {scope === "personal" && (
          <FilterMenu
            groups={[
              filterGroup(
                t("Status", "Статус"),
                state,
                [
                  ["all", t("All", "Все")],
                  ["on", t("Switched on", "Включённые")],
                  ["off", t("Switched off", "Выключенные")],
                ],
                setState,
              ),
              filterGroup(
                t("Sort", "Сортировка"),
                sort,
                [
                  ["date", t("Newest first", "Сначала новые")],
                  ["name", t("Name", "По названию")],
                ],
                setSort,
              ),
            ]}
          />
        )}
      </div>
      <Tabs
        className="px-scope"
        label={t("Show", "Показать")}
        value={scope}
        options={[
          { id: "popular", label: t("Popular", "Популярные") },
          { id: "trending", label: t("Trending", "В тренде") },
          { id: "official", label: t("Official", "Официальные") },
          { id: "personal", label: t("Yours", "Мои") },
        ]}
        onChange={show}
      />
      {scope !== "personal" ? (
        <SkillDirectory
          key={search.length > 1 ? `search:${search}` : scope}
          view={scope}
          query={search.length > 1 ? search : ""}
          added={new Set(catalog.map((skill) => skill.id))}
          onOpen={setOpened}
        />
      ) : (
        <>
          {!data && error === null && <Loading rows={6} shape="plugins" />}
          {!data && error !== null && (
            <RemoteProblem
              title={t("Skills did not load", "Навыки не загрузились")}
              error={error}
              site="https://genyxo.com/plugins?tab=skills"
              onRetry={reload}
            />
          )}
          {!installed.data && installed.error !== null && data && (
            <Problem
              text={t(
                "Skills from the catalog did not load.",
                "Навыки из каталога не загрузились.",
              )}
              onRetry={() => void installed.reload()}
            />
          )}
          {data &&
            !found &&
            installed.data &&
            (needle || state !== "all" ? (
              <NoMatches
                onReset={() => {
                  setQuery("");
                  setState("all");
                }}
              />
            ) : (
              <Empty title={t("No skills yet", "Навыков пока нет")} />
            ))}
          {mine.length > 0 && (
            <section className="px-section">
              <SectionTitle>{t("From the catalog", "Из каталога")}</SectionTitle>
              <InstalledSkills
                skills={mine}
                pins={pins}
                onOpen={setOpened}
                onToggle={(id, enabled) => void toggle(id, enabled)}
              />
            </section>
          )}
          {groups.map(
            ({ title, items }) =>
              items.length > 0 && (
                <section className="px-section" key={title}>
                  <SectionTitle>{title}</SectionTitle>
                  <ul className="px-list">
                    {items.map((skill) => (
                      <li key={skill.id} className="px-row">
                        <button
                          type="button"
                          className="px-row-main"
                          onClick={() => setUsing(skill)}
                        >
                          <span className="px-tile">
                            <Icon name="spark" />
                          </span>
                          <span className="px-copy">
                            <strong>
                              <span>{skill.name}</span>
                              {pins.has(skill.id) && <Icon name="pin" />}
                            </strong>
                            <small>{skill.description}</small>
                          </span>
                        </button>
                        <Menu
                          className="gx-icon-button"
                          label={t(
                            `Actions for ${skill.name}`,
                            `Действия с навыком ${skill.name}`,
                          )}
                          trigger={<Icon name="more" />}
                          items={actions(skill)}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ),
          )}
          {installed.data && !needle && state === "all" && (
            <RecommendedSkills
              added={new Set(catalog.map((skill) => skill.id))}
              onOpen={setOpened}
            />
          )}
        </>
      )}
      {github && (
        <GithubSkillDialog
          onClose={() => setGithub(false)}
          onFound={(skill) => {
            setGithub(false);
            setOpened(skill);
          }}
        />
      )}
      {opened && (
        <SkillDialog
          key={opened.id}
          target={opened}
          onClose={() => setOpened(null)}
          onChanged={installed.reload}
          onToggle={toggle}
        />
      )}
      {editing && (
        <SkillEditor
          skill={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            show("personal");
            await reload();
          }}
        />
      )}
      {using && <UseSkill skill={using} onClose={() => setUsing(null)} />}
    </>
  );
}

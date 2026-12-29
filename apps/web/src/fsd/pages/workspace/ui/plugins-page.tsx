"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { isWorkspaceSignInError, workspaceRequest, useWorkspace } from "@/features/workspace";
import { PluginLogo } from "@/shared/ui/plugin-logos";
import { WorkspaceDialog, WorkspaceIcon, WorkspaceMenu, WorkspaceTooltip } from "@/shared/ui/workspace";
import { CONNECT_ERRORS, integrationsRequest, isInstalled, pluginPath, type CatalogPlugin, type IntegrationCatalog, type PluginCategory } from "../model/integrations";
import { BackButton, CatalogHeader, ConfirmDelete, Field, Form, FormFooter, jsonBody, ResourceState, Search, tabKeys, useAction, useLabels, usePageQuery, usePins, useQueryState, useResource, useScrollReturn, type CatalogTab } from "./page-tools";
import { byName, FilterMenu, filterGroup, includesText, NoMatches } from "./filter-menu";
import { usePluginActions } from "./plugin-actions";
import type { InstalledSkill } from "../model/skills";
import { SkillsCatalog } from "./skills-catalog";
import { SkillDialog, SkillMark, SkillsDirectory } from "./skills-directory";
import { BarAction, SelectBox, SelectionBar, useSelection, type Selection } from "./selection";
import { CatalogSkeleton, InstalledSkeleton, RowsSkeleton } from "./skeletons";
import "./plugins-page.css";
import "./plugin-pages.css";

type Connection = { id: number; pluginId?: string; name: string; status: string; endpoint?: string; permissions?: string[] };
const SECTION_SIZE = 6;
type PluginState = "connected" | "available" | "soon";
const stateOf = (plugin: CatalogPlugin): PluginState => isInstalled(plugin) ? "connected" : plugin.configured ? "available" : "soon";
const RECOMMENDED = ["gmail", "google-calendar", "google-drive", "github", "notion", "slack", "linear", "figma"];
const popularity = (plugin: CatalogPlugin) => Number(plugin.categories.includes("popular"));

function useCatalog() {
  const [state, setState] = useState<{ data: IntegrationCatalog | null; error: string; loading: boolean }>({ data: null, error: "", loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    integrationsRequest<IntegrationCatalog>("").then(
      (data) => { if (live) setState({ data, error: "", loading: false }); },
      (error: unknown) => { if (live) setState({ data: null, error: error instanceof Error ? error.message : "Unable to load plugins", loading: false }); },
    );
    return () => { live = false; };
  }, [revision]);
  return { ...state, reload: useCallback(() => setRevision((value) => value + 1), []) };
}

export function WorkspacePluginsPage() {
  const [query, setQuery] = usePageQuery();
  const onTab = (tab: CatalogTab) => setQuery({ tab: tab === "all" ? null : tab, view: null, category: null, scope: null, q: null, status: null, sort: null });
  if (query.get("tab") === "skills") return <SkillsCatalog onTab={onTab} />;
  const all = query.get("tab") !== "plugins" && !["view", "category", "scope"].some((key) => query.has(key));
  return <PluginsCatalog key={String(all)} all={all} onTab={onTab} />;
}

function PluginsCatalog({ all, onTab }: { all: boolean; onTab: (tab: CatalogTab) => void }) {
  const l = useLabels(); const workspace = useWorkspace(); const [query, setQuery] = usePageQuery();
  const catalog = useCatalog();
  const actions = usePluginActions(catalog.reload);
  const categoryId = query.get("category"); const installedView = query.get("view") === "installed";
  const personal = query.get("scope") === "personal";
  const [search, setSearch] = useQueryState<string>("q", "");
  const [searchKey, setSearchKey] = useState(0);
  const [state, setState] = useQueryState<PluginState | "all">("status", "all", ["all", "connected", "available", "soon"]);
  const [sort, setSort] = useQueryState<"popular" | "name">("sort", "popular", ["popular", "name"]);
  const [menu, setMenu] = useState<{ plugin: CatalogPlugin; trigger: HTMLElement } | null>(null);
  const [addMenu, setAddMenu] = useState<HTMLElement | null>(null);
  const [removing, setRemoving] = useState<CatalogPlugin | null>(null);
  const skills = useResource<{ items: InstalledSkill[] }>("skills");
  const [skill, setSkill] = useState<{ id: string; name: string } | null>(null);
  useScrollReturn(`plugins:${all ? "all" : categoryId || (installedView ? "installed" : "home")}`, !catalog.loading);
  const selection = useSelection(catalog.data?.plugins || []);
  const plugins = selection.items;
  const categories = catalog.data?.categories || [];
  const pins = usePins("plugin");
  const installed = pins.first(plugins.filter(isInstalled), (plugin) => plugin.id);
  const recommended = [...new Set([...RECOMMENDED.flatMap((id) => plugins.filter((plugin) => plugin.id === id)), ...plugins.filter(popularity)])].filter((plugin) => stateOf(plugin) === "available").slice(0, 4);
  const mine = skills.data?.items || [];
  const category = categories.find((item) => item.id === categoryId) || null;
  const needle = search.trim().toLocaleLowerCase();
  const status = installedView ? "all" : state;
  const narrow = (list: CatalogPlugin[]) => list.filter((plugin) => (status === "all" || stateOf(plugin) === status) && includesText(needle, plugin.name, plugin.description))
    .sort(sort === "name" ? byName((plugin) => plugin.name) : (first, second) => popularity(second) - popularity(first));
  const reset = () => { setSearch(""); setSearchKey((key) => key + 1); setState("all"); };
  const find = <div className="pl-find">
    <Search key={searchKey} value={search} onChange={setSearch} label={l("searchPlugins", "Search plugins")} />
    {!all && (!personal || categoryId || installedView) && <FilterMenu groups={[
      ...(installedView ? [] : [filterGroup(l("status", "Status"), state, [["all", l("all", "All")], ["connected", l("pluginConnected", "Connected")], ["available", l("pluginAvailable", "Available")], ["soon", l("comingSoon", "Soon")]], setState)]),
      filterGroup(l("sort", "Sort"), sort, [["popular", l("popularFirst", "Popular first")], ["name", l("byName", "Name")]], setSort),
    ]} />}
  </div>;

  // A failed OAuth callback lands here with ?integrationError=.
  const errorParam = query.get("integrationError");
  useEffect(() => {
    if (!errorParam) return;
    workspace.notify(CONNECT_ERRORS[errorParam] || l("connectFailed", "The connection did not complete. Try again."), "error");
    setQuery({ integrationError: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorParam]);

  const skillRow = (item: InstalledSkill) => <li className="pl-row" key={item.id}><button className="pl-row-main" onClick={() => setSkill(item)}><SkillMark source={item.source} /><span className="pl-row-copy"><strong><span>{item.name}</span>{!item.enabled && <em className="pl-badge">{l("skillOff", "Switched off")}</em>}</strong><span>{l("skill", "Skill")} · {item.source}</span></span></button></li>;
  const row = (plugin: CatalogPlugin) => <PluginRow selection={installedView ? selection : undefined} note={all && isInstalled(plugin) ? `${l("connector", "Connector")} · ${plugin.connection?.account || plugin.developer}` : undefined} key={plugin.id} plugin={plugin} pinned={isInstalled(plugin) && pins.has(plugin.id)} busy={actions.busy === plugin.id} onConnect={() => void actions.connect(plugin)} onMenu={(trigger) => setMenu({ plugin, trigger })} />;

  const crumb = category ? category.name : installedView ? l("installed", "Installed") : null;
  let body: ReactNode;
  if (personal && !crumb) body = <PersonalPlugins search={needle} />;
  else if (catalog.loading || catalog.error) body = <div className="pl-state"><ResourceState skeleton={crumb ? <RowsSkeleton /> : <CatalogSkeleton />} icon="plugins" loading={catalog.loading} error={catalog.error} retry={catalog.reload} /></div>;
  else if (crumb) {
    const list = category ? narrow(plugins.filter((plugin) => plugin.categories.includes(category.id))) : pins.first(narrow(installed), (plugin) => plugin.id);
    body = list.length ? <ul className="pl-list" aria-label={crumb}>{list.map(row)}</ul> : installedView && !needle ? <EmptyInstalled /> : <NoMatches onReset={reset} />;
  } else if (all) {
    const found = needle ? narrow(plugins) : recommended;
    body = <>
      {found.length > 0 && <section className="pl-section" aria-labelledby="pl-recommended"><h2 id="pl-recommended" className="pl-section-title"><button onClick={() => needle ? setQuery({ tab: "plugins" }) : onTab("plugins")}>{needle ? l("connectors", "Connectors") : l("recommended", "Recommended")}<WorkspaceIcon name="chevron" size={15} /></button></h2><ul className="pl-list">{found.slice(0, needle ? 12 : 4).map(row)}</ul></section>}
      <section className="pl-section" aria-labelledby="pl-skills"><h2 id="pl-skills" className="pl-section-title"><button onClick={() => needle ? setQuery({ tab: "skills" }) : onTab("skills")}>{needle ? l("skills", "Skills") : l("popularSkills", "Popular skills")}<WorkspaceIcon name="chevron" size={15} /></button></h2><SkillsDirectory key={needle.length > 1 ? needle : "popular"} view="popular" query={needle.length > 1 ? needle : ""} limit={needle ? 12 : 6} added={new Set(mine.map((item) => item.id))} onOpen={setSkill} /></section>
    </>;
  } else if (needle || state !== "all" || sort === "name") {
    const list = narrow(plugins);
    body = <section className="pl-section" aria-labelledby="pl-results"><h2 id="pl-results" className="pl-section-title">{l("results", "Results")}</h2>{list.length ? <ul className="pl-list">{list.map(row)}</ul> : <NoMatches onReset={reset} />}</section>;
  } else body = <>{recommended.length > 0 && <section className="pl-section" aria-labelledby="pl-recommended"><h2 id="pl-recommended" className="pl-section-title">{l("recommended", "Recommended")}</h2><ul className="pl-list">{recommended.map(row)}</ul></section>}{categories.map((item) => <CategorySection key={item.id} category={item} onOpen={() => setQuery({ category: item.id })}>{plugins.filter((plugin) => plugin.categories.includes(item.id)).slice(0, SECTION_SIZE).map(row)}</CategorySection>)}</>;

  return <section className="wp-page wp-plugins pl-page" aria-label={l("pluginsAndSkills", "Plugins and skills")}>
    <CatalogHeader current={all ? "all" : "plugins"} onTab={onTab}>
      <WorkspaceTooltip label={l("integrationSettings", "Integration settings")} side="bottom"><button className="wp-icon-button" aria-label={l("integrationSettings", "Integration settings")} onClick={() => setQuery({ view: "installed", category: null, scope: null })}><WorkspaceIcon name="settings" /></button></WorkspaceTooltip>
      <button className="pl-add" aria-haspopup="menu" aria-expanded={Boolean(addMenu)} onClick={(event) => setAddMenu(addMenu ? null : event.currentTarget)}>{l("add", "Add")}<WorkspaceIcon name="chevron-down" size={14} /></button>
      {addMenu && <WorkspaceMenu trigger={addMenu} onClose={() => setAddMenu(null)} className="pl-menu"><button role="menuitem" onClick={() => { setAddMenu(null); setQuery({ scope: "public", category: null, view: null }); }}><WorkspaceIcon name="plugins" size={17} />{l("browsePlugins", "Browse plugins")}</button><button role="menuitem" onClick={() => { setAddMenu(null); setQuery({ scope: "personal", category: null, view: null, custom: "new" }); }}><WorkspaceIcon name="link" size={17} />{l("customApi", "Custom API / webhook")}</button><div className="pl-menu-divider" role="separator" /><button role="menuitem" onClick={() => { setAddMenu(null); setQuery({ tab: "skills", scope: null, category: null, view: null, add: "github" }); }}><WorkspaceIcon name="external" size={17} />{l("skillFromGithub", "Add from GitHub")}</button><button role="menuitem" onClick={() => { setAddMenu(null); setQuery({ tab: "skills", scope: null, category: null, view: null, add: "new" }); }}><WorkspaceIcon name="sparkles" size={17} />{l("newSkill", "New skill")}</button></WorkspaceMenu>}
    </CatalogHeader>

    {crumb ? <>
      <BackButton label={l("connectors", "Connectors")} onBack={() => setQuery({ tab: "plugins", category: null, view: null })} />
      <div className="pl-hero"><h1>{crumb}</h1><p>{category ? category.description : l("installedHint", "Plugins you connected. Manage access or disconnect at any time.")}</p></div>
      {find}
    </> : <>
      <div className="pl-hero"><h1>{all ? l("plugins", "Plugins") : l("connectors", "Connectors")}</h1><p>{l("pluginsSubtitle", "Connect plugins so Genyxo can work with your tools")}</p></div>
      {find}
      {all ? !needle && (catalog.loading || skills.loading ? <section className="pl-section"><h2 className="pl-section-title">{l("yourPlugins", "Your plugins")}</h2><RowsSkeleton count={4} /></section> : (installed.length > 0 || mine.length > 0) && <section className="pl-section" aria-labelledby="pl-yours">
        <h2 id="pl-yours" className="pl-section-title pl-yours">{l("yourPlugins", "Your plugins")}<button onClick={() => setQuery(installed.length ? { tab: "plugins", view: "installed" } : { tab: "skills", scope: "personal" })}>{l("showAll", "Show all")}<WorkspaceIcon name="arrow" size={15} /></button></h2>
        <ul className="pl-list">{installed.slice(0, mine.length ? 4 : 6).map(row)}{mine.slice(0, Math.max(2, 6 - installed.length)).map(skillRow)}</ul>
      </section>) : <><section className="pl-installed" aria-labelledby="pl-installed-title">
        <h2 id="pl-installed-title" className="pl-section-title"><button onClick={() => setQuery({ view: "installed" })}>{l("installed", "Installed")}<WorkspaceIcon name="chevron" size={15} /></button></h2>
        <div className="pl-strip">
          {installed.map((plugin) => <WorkspaceTooltip key={plugin.id} label={`${plugin.name}${plugin.connection?.account ? ` · ${plugin.connection.account}` : ""}`} side="bottom"><Link className="pl-tile pl-tile-lg" data-status={plugin.status} aria-label={plugin.name} href={pluginPath(plugin.id)}><PluginLogo id={plugin.id} size={26} /></Link></WorkspaceTooltip>)}
          {catalog.loading && <InstalledSkeleton />}
          {!catalog.loading && !installed.length && <p className="pl-muted">{l("noInstalled", "Your connected apps will appear here.")}</p>}
        </div>
      </section>
      <div className="wp-tabs pl-scope" role="tablist" onKeyDown={tabKeys} aria-label={l("catalogScope", "Catalog scope")}><button role="tab" aria-selected={!personal} onClick={() => setQuery({ scope: "public" })}>{l("public", "Public")}</button><button role="tab" aria-selected={personal} onClick={() => setQuery({ scope: "personal" })}>{l("personal", "Personal")}</button></div></>}
    </>}
    {catalog.data?.encryptionAvailable === false && <p className="pl-notice" role="note">{l("encryptionMissing", "Plugins that need an account are switched off on the Genyxo server for now. The rest already work.")}</p>}
    {body}

    <SelectionBar selection={selection} onAll={() => selection.all(narrow(installed))}>
      <BarAction danger icon="trash" label={l("disconnect", "Disconnect")} onClick={() => selection.remove(selection.chosen, actions.disconnect, catalog.reload)} />
    </SelectionBar>
    {menu && <WorkspaceMenu trigger={menu.trigger} onClose={() => setMenu(null)} className="pl-menu" placement="auto">
      {menu.plugin.status === "expired" ? <button role="menuitem" onClick={() => { const plugin = menu.plugin; setMenu(null); void actions.connect(plugin); }}><WorkspaceIcon name="link" size={17} />{l("reconnect", "Reconnect")}</button> : <button role="menuitem" onClick={() => { const plugin = menu.plugin; setMenu(null); actions.tryNow(plugin); }}><WorkspaceIcon name="new" size={17} />{l("tryNow", "Try now")}</button>}
      <Link role="menuitem" href={pluginPath(menu.plugin.id, true)} onClick={() => setMenu(null)}><WorkspaceIcon name="settings" size={17} />{l("manage", "Manage")}</Link>
      <button role="menuitem" onClick={() => { pins.toggle(menu.plugin.id); setMenu(null); }}><WorkspaceIcon name="pin" size={17} />{pins.has(menu.plugin.id) ? l("unpin", "Unpin") : l("pin", "Pin")}</button>
      <div className="pl-menu-divider" role="separator" />
      <button role="menuitem" className="ws-danger" onClick={() => { setRemoving(menu.plugin); setMenu(null); }}><WorkspaceIcon name="trash" size={17} />{l("delete", "Delete")}</button>
    </WorkspaceMenu>}
    {skill && <SkillDialog key={skill.id} id={skill.id} name={skill.name} onClose={() => setSkill(null)} onChanged={skills.reload} onToggle={async (id, enabled) => { try { await workspaceRequest("skills", jsonBody({ id, enabled }, "PATCH")); skills.reload(); return true; } catch (error) { workspace.notify(error instanceof Error ? error.message : l("saveError", "Unable to save changes"), "error"); return false; } }} />}
    {removing && <ConfirmDelete name={removing.name} message={l("disconnectConfirm", "Disconnect this plugin? Chats will no longer be able to use it.")} onClose={() => setRemoving(null)} onDelete={() => actions.disconnect(removing)} />}
  </section>;
}

function CategorySection({ category, onOpen, children }: { category: PluginCategory; onOpen: () => void; children: ReactNode }) {
  const id = `pl-category-${category.id}`;
  return <section className="pl-section" aria-labelledby={id}><h2 id={id} className="pl-section-title"><button onClick={onOpen}>{category.name}<WorkspaceIcon name="chevron" size={15} /></button></h2><ul className="pl-list">{children}</ul></section>;
}

function EmptyInstalled() {
  const l = useLabels();
  return <div className="wp-state pl-empty"><span className="gx-state-icon"><WorkspaceIcon name="plugins" size={26} /></span><h2>{l("noInstalledTitle", "No plugins connected yet")}</h2><p>{l("noInstalledHint", "Connect a plugin and every chat model can use it.")}</p></div>;
}

function PluginRow({ plugin, selection, note, pinned, busy, onConnect, onMenu }: { plugin: CatalogPlugin; selection?: Selection; note?: string; pinned: boolean; busy: boolean; onConnect: () => void; onMenu: (trigger: HTMLElement) => void }) {
  const l = useLabels();
  const kind = isInstalled(plugin) ? "menu" : plugin.configured ? "connect" : "soon";
  const label = kind === "menu" ? `${l("itemActions", "Actions for")} ${plugin.name}` : kind === "connect" ? `${l("connect", "Connect")} ${plugin.name}` : `${l("about", "About")} ${plugin.name}`;
  const badge = plugin.status === "unconfigured" ? l("comingSoon", "Soon") : plugin.status === "expired" ? l("reconnectNeeded", "Reconnect") : null;
  const action = <button className="pl-row-action" data-kind={kind} aria-label={label} aria-haspopup={kind === "menu" ? "menu" : undefined} disabled={busy} onClick={(event) => kind === "menu" ? onMenu(event.currentTarget) : onConnect()}>{busy ? <span className="pl-spinner" aria-hidden="true" /> : <WorkspaceIcon name={kind === "menu" ? "more" : "plus"} size={20} />}</button>;
  return <li className="pl-row" data-status={plugin.status}>
    <Link className="pl-row-main" href={pluginPath(plugin.id)}>
      <span className="pl-tile"><PluginLogo id={plugin.id} size={22} /></span>
      <span className="pl-row-copy"><strong>{plugin.name}{pinned && <WorkspaceIcon name="pin" size={13} />}{badge && <em className={`pl-badge${plugin.status === "expired" ? " pl-badge-warn" : ""}`}>{badge}</em>}</strong><span>{note || plugin.description}</span></span>
    </Link>
    {selection && <SelectBox id={plugin.id} name={plugin.name} selection={selection} />}
    <WorkspaceTooltip label={label} side="bottom">{kind === "soon" ? <Link className="pl-row-action" data-kind="soon" aria-label={label} href={pluginPath(plugin.id)}><WorkspaceIcon name="lock" size={17} /></Link> : action}</WorkspaceTooltip>
  </li>;
}

/** Personal tab: the user's own HTTPS endpoints (configuration only). */
function PersonalPlugins({ search }: { search: string }) {
  const l = useLabels(); const [query, setQuery] = usePageQuery();
  const resource = useResource<{ connections: Connection[] }>("plugins");
  const [deleting, setDeleting] = useState<Connection | null>(null);
  const editingId = query.get("custom");
  const connections = (resource.data?.connections || []).filter((item) => (!item.pluginId || item.pluginId === "personal-api") && `${item.name} ${item.endpoint || ""}`.toLocaleLowerCase().includes(search));
  const editing = editingId === "new" ? "new" : connections.find((item) => String(item.id) === editingId) || null;
  const mutate = async (path: string, init?: RequestInit) => { const result = await workspaceRequest(path, init); resource.reload(); return result; };
  if (resource.error && isWorkspaceSignInError(resource.error)) return <ResourceState skeleton={null} loading={false} error={resource.error} retry={resource.reload} />;
  return <section className="pl-section" aria-labelledby="pl-personal">
    <h2 id="pl-personal" className="pl-section-title">{l("yourCollection", "Your collection")}</h2>
    {resource.loading || resource.error ? <ResourceState skeleton={<RowsSkeleton count={2} />} icon="plugins" loading={resource.loading} error={resource.error} retry={resource.reload} /> : <ul className="pl-list">
      {connections.map((item) => <li className="pl-row" key={item.id}><button className="pl-row-main" onClick={() => setQuery({ custom: String(item.id) })}><span className="pl-tile"><PluginLogo id="personal-api" size={22} /></span><span className="pl-row-copy"><strong>{item.name}</strong><span>{item.endpoint || l("personalIntegration", "Personal integration")}</span></span></button><WorkspaceTooltip label={`${l("settingsFor", "Settings for")} ${item.name}`} side="bottom"><button className="pl-row-action" data-kind="menu" aria-label={`${l("settingsFor", "Settings for")} ${item.name}`} onClick={() => setQuery({ custom: String(item.id) })}><WorkspaceIcon name="more" /></button></WorkspaceTooltip></li>)}
      <li className="pl-row pl-row-add"><button className="pl-row-main" onClick={() => setQuery({ custom: "new" })}><span className="pl-tile"><WorkspaceIcon name="plus" size={20} /></span><span className="pl-row-copy"><strong>{l("customApi", "Custom API / webhook")}</strong><span>{l("customApiHint", "Store an HTTPS endpoint and key for your own tools")}</span></span></button></li>
    </ul>}
    {editing && <ConnectionEditor connection={editing === "new" ? null : editing} onClose={() => setQuery({ custom: null })} onSave={(body) => mutate(`connections${editing === "new" ? "" : `/${editing.id}`}`, jsonBody(body, editing === "new" ? "POST" : "PATCH"))} onDelete={editing === "new" ? undefined : () => { setDeleting(editing); setQuery({ custom: null }); }} />}
    {deleting && <ConfirmDelete name={deleting.name} onClose={() => setDeleting(null)} onDelete={() => mutate(`connections/${deleting.id}`, { method: "DELETE" })} />}
  </section>;
}

function ConnectionEditor({ connection, onClose, onSave, onDelete }: { connection: Connection | null; onClose: () => void; onSave: (body: unknown) => Promise<unknown>; onDelete?: () => void }) {
  const l = useLabels(); const action = useAction(onClose); const [name, setName] = useState(connection?.name || ""); const [endpoint, setEndpoint] = useState(connection?.endpoint || ""); const [apiKey, setApiKey] = useState(""); const [permissions, setPermissions] = useState(connection?.permissions?.join("\n") || "");
  return <WorkspaceDialog title={connection ? l("connectionSettings", "Connection settings") : l("customApi", "Custom API / webhook")} onClose={onClose}><Form noValidate className="wp-form" onSubmit={(event) => { event.preventDefault(); if (name.trim()) void action.run(() => onSave({ name: name.trim(), endpoint, permissions: permissions.split("\n").map((value) => value.trim()).filter(Boolean), ...(apiKey ? { apiKey } : {}) })); }}><Field label={l("name", "Name")}><input autoFocus required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} /></Field><Field label={l("httpsEndpoint", "HTTPS endpoint")}><input type="url" required pattern="https://.*" placeholder="https://example.com/api" value={endpoint} onChange={(event) => setEndpoint(event.target.value)} /></Field><Field label={l("apiKey", "API key (optional)")}><input type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} /></Field><Field label={l("allowedActions", "Allowed actions (one per line)")}><textarea className="resize-none" rows={3} value={permissions} onChange={(event) => setPermissions(event.target.value)} /></Field>{connection && <p className="wp-notice">{l("secretStored", "Existing credentials stay on the server. Enter a key only to replace it.")}</p>}<p className="wp-muted">{l("connectionHint", "Saving configuration does not verify a live connection.")}</p>{onDelete && <button className="wp-danger" type="button" onClick={onDelete}>{l("disconnect", "Disconnect")}</button>}<FormFooter {...action} onClose={onClose} /></Form></WorkspaceDialog>;
}

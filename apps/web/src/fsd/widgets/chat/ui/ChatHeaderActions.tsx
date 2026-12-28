"use client";
import { useCallback, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import { ShareDialog, useWorkspace, workspaceRequest } from "@/features/workspace";
import { WorkspaceDialog, WorkspaceIcon, WorkspaceMenu, WorkspaceTooltip } from "@/shared/ui/workspace";

export function ChatHeaderActions() {
  const { t } = useLanguage();
  const workspace = useWorkspace();
  const id = workspace.selectedChatId;
  const chat = workspace.conversations.find((item) => item.id === id);
  const [share, setShare] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const menu = Boolean(menuAnchor);
  const setMenu = (open: boolean) => { if (!open) setMenuAnchor(null); };
  const [rename, setRename] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const patch = useCallback(async (body: Record<string, unknown>) => {
    if (!id) return;
    setMenu(false);
    try { await workspaceRequest(`conversations/${id}`, { method: "PATCH", body: JSON.stringify(body) }); await workspace.refresh(); }
    catch (caught) { workspace.notify(caught instanceof Error ? caught.message : t("chat.menu.couldnt_update_the_chat", "Couldn't update the chat"), "error"); }
  }, [id, t, workspace]);
  if (!id || !chat) return null;
  return <div className="gx-chat-actions">
    <WorkspaceTooltip label={t("chat.menu.share", "Share")} side="bottom">
      <button type="button" className="gx-chat-action is-share" onClick={() => setShare(true)}><WorkspaceIcon name="share" size={17} /><span>{t("chat.menu.share", "Share")}</span></button>
    </WorkspaceTooltip>
    <WorkspaceTooltip label={t("chat.menu.more", "More")} side="bottom" disabled={menu}>
      <button type="button" className="gx-chat-action" aria-label={t("chat.menu.chat_options", "Chat options")} aria-haspopup="menu" aria-expanded={menu} onClick={(event) => setMenuAnchor(menu ? null : event.currentTarget)}><WorkspaceIcon name="more" size={18} /></button>
    </WorkspaceTooltip>
    {menu && <WorkspaceMenu trigger={menuAnchor} onClose={() => setMenu(false)} className="gx-chat-menu">
      <button type="button" role="menuitem" className="ws-sidebar-menu-item" onClick={() => { setMenu(false); setRename(chat.title); }}><WorkspaceIcon name="edit" size={16} /><span>{t("chat.menu.rename", "Rename")}</span></button>
      <button type="button" role="menuitem" className="ws-sidebar-menu-item" onClick={() => void patch({ pinned: !chat.pinnedAt })}><WorkspaceIcon name="pin" size={16} /><span>{chat.pinnedAt ? t("chat.menu.unpin", "Unpin") : t("chat.menu.pin", "Pin")}</span></button>
      <button type="button" role="menuitem" className="ws-sidebar-menu-item" onClick={() => { setMenu(false); setShare(true); }}><WorkspaceIcon name="link" size={16} /><span>{t("chat.menu.share_link", "Share link")}</span></button>
      <div className="ws-menu-divider" />
      <button type="button" role="menuitem" className="ws-sidebar-menu-item" onClick={() => void patch({ archived: true }).then(() => workspace.startNewChat())}><WorkspaceIcon name="archive" size={16} /><span>{t("chat.menu.archive", "Archive")}</span></button>
      <button type="button" role="menuitem" className="ws-sidebar-menu-item is-danger" onClick={() => { setMenu(false); setConfirmDelete(true); }}><WorkspaceIcon name="trash" size={16} /><span>{t("chat.menu.delete", "Delete")}</span></button>
    </WorkspaceMenu>}
    {share && <ShareDialog chatId={id} title={chat.title} onClose={() => setShare(false)} />}
    {rename !== null && <WorkspaceDialog title={t("chat.menu.rename_chat", "Rename chat")} onClose={() => setRename(null)}>
      <form className="gx-rename" onSubmit={(event) => { event.preventDefault(); if (rename.trim()) void patch({ title: rename.trim() }).then(() => setRename(null)); }}>
        <input autoFocus value={rename} maxLength={120} aria-label={t("chat.menu.chat_name", "Chat name")} onChange={(event) => setRename(event.target.value)} />
        <div><button type="button" onClick={() => setRename(null)}>{t("chat.menu.cancel", "Cancel")}</button><button type="submit" className="is-primary" disabled={!rename.trim()}>{t("chat.menu.save", "Save")}</button></div>
      </form>
    </WorkspaceDialog>}
    {confirmDelete && <WorkspaceDialog title={t("chat.menu.delete_chat", "Delete chat?")} onClose={() => setConfirmDelete(false)}>
      <p className="gx-share-note">{t("chat.menu.the_chat_and_its_shared_link", "The chat and its shared link will be deleted. You can restore it for 30 days.")}</p>
      <div className="gx-rename"><div><button type="button" onClick={() => setConfirmDelete(false)}>{t("chat.menu.cancel", "Cancel")}</button><button type="button" className="is-danger" onClick={() => void workspaceRequest(`conversations/${id}`, { method: "DELETE" }).then(() => { setConfirmDelete(false); workspace.startNewChat(); return workspace.refresh(); })}>{t("chat.menu.delete", "Delete")}</button></div></div>
    </WorkspaceDialog>}
  </div>;
}

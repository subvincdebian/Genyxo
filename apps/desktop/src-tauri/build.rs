fn main() {
    let system = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let windows = system == "windows";
    let desk = windows || system == "macos";
    let lab = windows && std::env::var_os("CARGO_FEATURE_NATIVE_ACCOUNT_LAB").is_some();
    let account = desk && std::env::var_os("CARGO_FEATURE_NATIVE_ACCOUNT").is_some();
    for (name, on) in [
        ("desk", desk),
        ("menus", desk && !lab),
        ("product", account),
        ("signed_in", account || lab),
        ("old_menu", !windows && !account || lab),
    ] {
        println!("cargo:rustc-check-cfg=cfg({name})");
        if on {
            println!("cargo:rustc-cfg={name}");
        }
    }
    let mut commands = vec!["desktop_version"];
    if desk {
        commands.extend([
            "desktop_menu_window",
            "desktop_window_state",
            "desktop_menu_pick_folder",
        ]);
        if !lab {
            commands.extend([
                "desktop_menu_open_terminal",
                "desktop_menu_move_preview",
                "desktop_menu_receive_preview",
                "desktop_menu_confirm_preview",
            ]);
        }
    }
    if account {
        commands.extend([
            "desktop_account_status",
            "desktop_account_begin",
            "desktop_account_cancel",
            "desktop_account_logout",
            "desktop_account_profile",
            "desktop_account_usage",
            "desktop_account_name_state",
            "desktop_account_save_name",
            "desktop_workspace_call",
            "desktop_workspace_stream",
            "desktop_workspace_stop",
            "desktop_workspace_image",
            "desktop_open_link",
            "desktop_notify",
            "desktop_code_projects",
            "desktop_code_open",
            "desktop_code_forget",
            "desktop_code_reveal",
            "desktop_code_trust",
            "desktop_code_permit",
            "desktop_code_status",
            "desktop_code_mode",
            "desktop_code_branches",
            "desktop_code_switch",
            "desktop_code_worktree",
            "desktop_code_files",
            "desktop_code_hosts",
            "desktop_code_site",
            "desktop_code_ssh_config",
            "desktop_code_folders",
            "desktop_code_connect",
            "desktop_code_diff",
            "desktop_code_list",
            "desktop_code_read",
            "desktop_code_search",
            "desktop_code_write",
            "desktop_code_remove",
            "desktop_code_run",
            "desktop_code_cancel",
            "desktop_code_documents",
            "desktop_sound_start",
            "desktop_sound_read",
            "desktop_sound_stop",
            "desktop_files_state",
            "desktop_files_add",
            "desktop_files_remove",
            "desktop_files_refresh",
            "desktop_files_find",
            "desktop_files_open",
            "desktop_code_document",
            "desktop_code_review",
            "desktop_code_pull",
            "desktop_code_pull_create",
            "desktop_code_tasks",
            "desktop_code_tasks_clear",
            "desktop_code_task_start",
            "desktop_code_task_output",
            "desktop_code_task_stop",
            "desktop_code_terminal_open",
            "desktop_code_terminal_write",
            "desktop_code_terminal_resize",
            "desktop_code_terminal_ack",
            "desktop_code_terminal_busy",
            "desktop_code_terminal_close",
            "desktop_font",
            "desktop_screen_sources",
            "desktop_screen_picture",
            "desktop_pet_show",
            "desktop_pet_zones",
            "desktop_pet_typing",
            "desktop_pet_home",
            "desktop_hands_allowed",
            "desktop_hands_allow",
            "desktop_hands_begin",
            "desktop_hands_hold",
            "desktop_hands_end",
            "desktop_hands_look",
            "desktop_hands_picture",
            "desktop_hands_act",
            "desktop_hands_clicked",
            "desktop_hands_calm",
            "desktop_record_begin",
            "desktop_record_notes",
            "desktop_record_end",
            "desktop_hands_places",
            "desktop_hands_only",
            "desktop_prefs",
            "desktop_prefs_save",
            "desktop_prefs_folder",
            "desktop_busy",
            "desktop_flash",
            "desktop_save_file",
            "desktop_storage",
            "desktop_storage_clear",
            "desktop_storage_open",
            "desktop_restart",
            "desktop_menu_bar",
            "desktop_quick_state",
            "desktop_quick_hide",
            "desktop_quick_edit",
            "desktop_quick_type",
            "desktop_quick_send",
            "desktop_quick_selection",
            "desktop_quick_replace",
            "desktop_quick_take",
            "desktop_code_worktrees",
            "desktop_code_worktree_remove",
            "desktop_code_move",
            "desktop_update_status",
            "desktop_update_check",
            "desktop_update_download",
            "desktop_update_restart",
        ]);
    }
    if lab {
        commands.extend([
            "desktop_lab_auth_status",
            "desktop_lab_auth_begin",
            "desktop_lab_auth_logout",
            "lab_chat_start",
            "lab_chat_stop",
        ]);
    }
    // The manifest requires a static borrow; this one-shot build process owns the list.
    let manifest = tauri_build::AppManifest::new().commands(Box::leak(commands.into_boxed_slice()));
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("desktop build metadata");
}

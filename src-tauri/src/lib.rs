mod clip;
mod commands;
mod db;
pub mod extension_bridge;
mod import;
mod migrate;
mod ml;
mod models;
mod phash;
mod probes;
mod reporter;
mod state;
mod thumb;
mod update;
mod url_import;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    migrate::from_old_identifier(&context.config().identifier);
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .expect("app_config_dir");
            let state = state::AppState::new(config_dir).expect("AppState::new");
            ml::upgrade_runtime_if_needed(state.config_dir.clone(), state.http.clone());
            {
                let s = state.clone();
                std::thread::spawn(move || {
                    let t = std::time::Instant::now();
                    match import::warm_thumb_cache(&s) {
                        Ok((filled, failed)) => eprintln!(
                            "thumb cache: filled {} failed {} in {:.1}s",
                            filled,
                            failed,
                            t.elapsed().as_secs_f32()
                        ),
                        Err(e) => eprintln!("thumb cache: {}", e),
                    }
                });
            }
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            update::check_update,
            update::install_update,
            commands::list_libraries,
            commands::add_library,
            commands::rename_library,
            commands::delete_library,
            commands::set_active_library,
            commands::open_library_dir,
            commands::scan_library,
            commands::capture_screenshot,
            commands::list_folders,
            commands::list_subfolders,
            commands::folder_collage_items,
            commands::create_folder,
            commands::rename_folder,
            commands::delete_folder,
            commands::list_collections,
            commands::create_collection,
            commands::delete_collection,
            commands::add_item_to_collection,
            commands::remove_item_from_collection,
            commands::list_tags,
            commands::list_source_sites,
            commands::list_authors,
            commands::add_tag_to_item,
            commands::remove_tag_from_item,
            commands::delete_tag,
            commands::rename_collection,
            commands::set_collection_parent,
            commands::set_folder_parent,
            commands::find_duplicates,
            commands::phash_backfill,
            commands::list_boards,
            commands::create_board,
            commands::rename_board,
            commands::set_board_parent,
            commands::delete_board,
            commands::get_board_items,
            commands::get_board_view,
            commands::add_item_to_board,
            commands::update_board_item,
            commands::remove_item_from_board,
            commands::get_board_meta,
            commands::upsert_board_settings,
            commands::upsert_board_annotation,
            commands::upsert_board_annotations_bulk,
            commands::delete_board_annotation,
            commands::upsert_board_image_meta,
            commands::append_board_op,
            commands::get_board_ops_since,
            commands::query_items,
            commands::get_item,
            commands::set_item_folder,
            commands::set_item_favorite,
            commands::set_item_title,
            commands::set_item_notes,
            commands::delete_item,
            commands::restore_item,
            commands::permanently_delete_item,
            commands::empty_trash,
            commands::import_paths,
            commands::import_bytes,
            commands::import_url,
            commands::resolve_item_asset,
            commands::reveal_item,
            commands::save_video_thumb,
            commands::ai_status,
            commands::ai_download_model,
            commands::ai_tag_items,
            commands::clip_status,
            commands::clip_download_models,
            commands::clip_embed_items,
            commands::clip_search,
            commands::clip_clear_embeddings,
            commands::clip_describe,
            commands::clip_reload,
            commands::cloud_info_for_path,
            commands::cloud_info_for_libraries,
        ])
        .run(context)
        .expect("error while running tauri application");
}

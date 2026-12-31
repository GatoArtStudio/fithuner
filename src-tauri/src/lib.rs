mod domains;
mod interface;

use std::sync::{Arc, Mutex};

use ::tauri::{Emitter, Manager};

use domains::app_updates::application::{
    CheckForUpdate, CheckForUpdateUseCase, DownloadUpdate, DownloadUpdateUseCase, InstallUpdate,
    InstallUpdateUseCase, OpenReleasePage, OpenReleasePageUseCase,
};
use domains::app_updates::infrastructure::{
    SystemLinkOpener, TauriApplicationRestarter, TauriUpdateSource,
};
use domains::directory_browsing::application::{ListDirectory, ListDirectoryUseCase};
use domains::directory_browsing::infrastructure::{
    RemoteFileSystem, RoutingFileSystem, StdFileSystem,
};
use domains::file_clipboard::application::{
    ClearCutMarker, ClearCutMarkerUseCase, PlaceFilesOnClipboard, PlaceFilesOnClipboardUseCase,
    ReadClipboardFiles, ReadClipboardFilesUseCase,
};
use domains::file_clipboard::infrastructure::{ClipboardRsAdapter, InMemoryCutMarker};
use domains::file_operations::application::{
    CleanOpeningFolders, CleanOpeningFoldersUseCase, CreateEntry, CreateEntryUseCase,
    DeleteEntriesPermanently, DeleteEntriesPermanentlyUseCase, EntryWriterPort, MoveEntries,
    MoveEntriesUseCase, OpenDownloadedCopy, OpenDownloadedCopyUseCase, OpenEntry, OpenEntryUseCase,
    PrepareOpeningFolder, PrepareOpeningFolderUseCase, RenameEntry, RenameEntryUseCase,
    RestoreEntries, RestoreEntriesUseCase, TrashEntries, TrashEntriesUseCase,
};
use domains::file_operations::infrastructure::{
    RemoteEntryWriter, RoutingEntryWriter, StdEntryWriter, StdOpeningFolders, SystemClock,
    SystemFileOpener, TrashCrateAdapter,
};
use domains::file_preview::application::{
    ReadImagePreview, ReadImagePreviewUseCase, ReadTextPreview, ReadTextPreviewUseCase,
    SummarizeFolder, SummarizeFolderUseCase,
};
use domains::file_preview::infrastructure::{
    RemotePreviewSource, RoutingPreviewSource, StdPreviewSource,
};
use domains::file_transfer::application::{TransferEntries, TransferEntriesUseCase};
use domains::file_transfer::infrastructure::{
    RemoteTransferFileSystem, RoutingTransferFileSystem, StdTransferFileSystem,
};
use domains::folder_search::application::{SearchFolder, SearchFolderUseCase};
use domains::folder_search::infrastructure::StdFolderWalker;
use domains::folder_watching::application::{
    FolderWatcherPort, UpdateWatchedFolders, UpdateWatchedFoldersUseCase,
};
use domains::folder_watching::infrastructure::{NoopFolderWatcher, NotifyFolderWatcher};
use domains::native_drag::application::{StartNativeDrag, StartNativeDragUseCase};
use domains::native_drag::infrastructure::{OsDragAdapter, StdEntryChecker};
#[cfg(target_os = "linux")]
use domains::open_requests::application::DefaultFileManagerPort;
use domains::open_requests::application::{
    QueueOpenRequests, QueueOpenRequestsUseCase, TakeOpenRequests, TakeOpenRequestsUseCase,
};
use domains::open_requests::domain::OpenRequestQueue;
#[cfg(target_os = "linux")]
use domains::open_requests::infrastructure::GioDefaultFileManager;
use domains::open_requests::infrastructure::{StdPathInspector, TauriOpenRequestsNotifier};
use domains::places::application::{ListPlaces, ListPlacesUseCase};
use domains::places::infrastructure::OsPlacesProvider;
use domains::remote_connections::application::{
    ConnectToServer, ConnectToServerUseCase, DisconnectFromServer, DisconnectFromServerUseCase,
    ForgetServerIdentity, ForgetServerIdentityUseCase, ListConnections, ListConnectionsUseCase,
    PendingIdentities, PickPrivateKeyFile, PickPrivateKeyFileUseCase, RemoteFilesPort,
    RemoveConnection, RemoveConnectionUseCase, SaveConnection, SaveConnectionUseCase, TrustServer,
    TrustServerUseCase,
};
use domains::remote_connections::infrastructure::adapters::known_hosts::FileServerIdentities;
use domains::remote_connections::infrastructure::adapters::new_connection_id;
use domains::remote_connections::infrastructure::adapters::persistence::JsonConnectionRepository;
use domains::remote_connections::infrastructure::adapters::russh_session::RusshRemoteSession;
use domains::remote_connections::infrastructure::adapters::system_dialog::TauriKeyFilePicker;
use domains::remote_connections::infrastructure::adapters::system_keyring::SystemKeyringStore;
use domains::settings::application::{
    LoadSettings, LoadSettingsUseCase, SaveSettings, SaveSettingsUseCase,
};
use domains::settings::infrastructure::JsonSettingsRepository;
use domains::trash_bin::application::{
    IsTrashViewAvailable, IsTrashViewAvailableUseCase, ListTrash, ListTrashUseCase,
    OpenSystemTrash, OpenSystemTrashUseCase, PurgeTrashedEntries, PurgeTrashedEntriesUseCase,
    RestoreTrashedEntries, RestoreTrashedEntriesUseCase,
};
use domains::trash_bin::infrastructure::{SystemTrashOpener, TrashCrateBin};
#[cfg(target_os = "linux")]
use interface::dbus::file_manager::start_file_manager_service;
use interface::tauri::app_updates::commands::DownloadInProgress;
use interface::tauri::folder_watching::commands::FOLDER_CHANGED_EVENT;
use interface::tauri::folder_watching::dtos::FolderChangedDto;
use interface::tauri::open_requests::single_instance::{
    current_working_directory, queue_arguments, single_instance_enabled, single_instance_plugin,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("warn"))
        .try_init();

    let config_folder = dirs::config_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("fithuner");

    let server_identities = Arc::new(FileServerIdentities::new(
        config_folder.join("known_hosts"),
        dirs::home_dir().map(|home| home.join(".ssh").join("known_hosts")),
    ));
    let remote_sessions = Arc::new(
        RusshRemoteSession::new(server_identities.clone())
            .expect("the remote connection runtime could not start"),
    );
    let remote_files: Arc<dyn RemoteFilesPort> = Arc::new(remote_sessions.files());
    let entry_writer: Arc<dyn EntryWriterPort> = Arc::new(RoutingEntryWriter::new(
        Arc::new(StdEntryWriter),
        Arc::new(RemoteEntryWriter::new(remote_files.clone())),
    ));
    let connection_repository = Arc::new(JsonConnectionRepository::new(
        config_folder.join("connections.json"),
    ));
    let credential_store = Arc::new(SystemKeyringStore);
    let pending_identities = Arc::new(PendingIdentities::default());

    let remote_file_system = Arc::new(RemoteFileSystem::new(remote_sessions.clone()));
    let list_directory: Arc<dyn ListDirectoryUseCase> = Arc::new(ListDirectory::new(Arc::new(
        RoutingFileSystem::new(Arc::new(StdFileSystem), remote_file_system),
    )));
    let list_connections: Arc<dyn ListConnectionsUseCase> = Arc::new(ListConnections::new(
        connection_repository.clone(),
        remote_sessions.clone(),
    ));
    let save_connection: Arc<dyn SaveConnectionUseCase> = Arc::new(SaveConnection::new(
        connection_repository.clone(),
        credential_store.clone(),
        remote_sessions.clone(),
        pending_identities.clone(),
        Box::new(new_connection_id),
    ));
    let remove_connection: Arc<dyn RemoveConnectionUseCase> = Arc::new(RemoveConnection::new(
        connection_repository.clone(),
        credential_store.clone(),
        remote_sessions.clone(),
        pending_identities.clone(),
    ));
    let connect_to_server: Arc<dyn ConnectToServerUseCase> = Arc::new(ConnectToServer::new(
        connection_repository.clone(),
        credential_store.clone(),
        remote_sessions.clone(),
        pending_identities.clone(),
    ));
    let trust_server: Arc<dyn TrustServerUseCase> = Arc::new(TrustServer::new(
        connection_repository.clone(),
        server_identities.clone(),
        pending_identities,
    ));
    let forget_server_identity: Arc<dyn ForgetServerIdentityUseCase> = Arc::new(
        ForgetServerIdentity::new(connection_repository, server_identities),
    );
    let disconnect_from_server: Arc<dyn DisconnectFromServerUseCase> =
        Arc::new(DisconnectFromServer::new(remote_sessions.clone()));
    let list_places: Arc<dyn ListPlacesUseCase> =
        Arc::new(ListPlaces::new(Arc::new(OsPlacesProvider)));
    let open_entry: Arc<dyn OpenEntryUseCase> =
        Arc::new(OpenEntry::new(Arc::new(SystemFileOpener)));
    let create_entry: Arc<dyn CreateEntryUseCase> =
        Arc::new(CreateEntry::new(entry_writer.clone()));
    let rename_entry: Arc<dyn RenameEntryUseCase> =
        Arc::new(RenameEntry::new(entry_writer.clone()));
    let trash_adapter = Arc::new(TrashCrateAdapter);
    let trash_entries: Arc<dyn TrashEntriesUseCase> =
        Arc::new(TrashEntries::new(trash_adapter.clone()));
    let restore_entries: Arc<dyn RestoreEntriesUseCase> =
        Arc::new(RestoreEntries::new(trash_adapter));
    let move_entries: Arc<dyn MoveEntriesUseCase> =
        Arc::new(MoveEntries::new(entry_writer.clone()));
    let delete_entries_permanently: Arc<dyn DeleteEntriesPermanentlyUseCase> =
        Arc::new(DeleteEntriesPermanently::new(entry_writer));

    let trash_bin = Arc::new(TrashCrateBin);
    let is_trash_view_available: Arc<dyn IsTrashViewAvailableUseCase> =
        Arc::new(IsTrashViewAvailable::new(trash_bin.clone()));
    let list_trash: Arc<dyn ListTrashUseCase> = Arc::new(ListTrash::new(trash_bin.clone()));
    let restore_trashed_entries: Arc<dyn RestoreTrashedEntriesUseCase> =
        Arc::new(RestoreTrashedEntries::new(trash_bin.clone()));
    let purge_trashed_entries: Arc<dyn PurgeTrashedEntriesUseCase> =
        Arc::new(PurgeTrashedEntries::new(trash_bin));
    let open_system_trash: Arc<dyn OpenSystemTrashUseCase> =
        Arc::new(OpenSystemTrash::new(Arc::new(SystemTrashOpener)));

    let transfer_entries: Arc<dyn TransferEntriesUseCase> = Arc::new(TransferEntries::new(
        Arc::new(RoutingTransferFileSystem::new(
            Arc::new(StdTransferFileSystem),
            Arc::new(RemoteTransferFileSystem::new(remote_files.clone())),
        )),
    ));
    let transfer_sessions =
        Arc::new(interface::tauri::file_transfer::sessions::TransferSessions::default());

    let system_clipboard = Arc::new(ClipboardRsAdapter::new());
    let cut_marker = Arc::new(InMemoryCutMarker::default());
    let place_files_on_clipboard: Arc<dyn PlaceFilesOnClipboardUseCase> = Arc::new(
        PlaceFilesOnClipboard::new(system_clipboard.clone(), cut_marker.clone()),
    );
    let read_clipboard_files: Arc<dyn ReadClipboardFilesUseCase> = Arc::new(
        ReadClipboardFiles::new(system_clipboard, cut_marker.clone()),
    );
    let clear_cut_marker: Arc<dyn ClearCutMarkerUseCase> =
        Arc::new(ClearCutMarker::new(cut_marker));

    let settings_repository = Arc::new(JsonSettingsRepository::new(
        config_folder.join("settings.json"),
    ));
    let load_settings: Arc<dyn LoadSettingsUseCase> =
        Arc::new(LoadSettings::new(settings_repository.clone()));
    let save_settings: Arc<dyn SaveSettingsUseCase> =
        Arc::new(SaveSettings::new(settings_repository));

    let preview_source = Arc::new(RoutingPreviewSource::new(
        Arc::new(StdPreviewSource),
        Arc::new(RemotePreviewSource::new(remote_files.clone())),
    ));
    let read_text_preview: Arc<dyn ReadTextPreviewUseCase> =
        Arc::new(ReadTextPreview::new(preview_source.clone()));
    let read_image_preview: Arc<dyn ReadImagePreviewUseCase> =
        Arc::new(ReadImagePreview::new(preview_source.clone()));
    let summarize_folder: Arc<dyn SummarizeFolderUseCase> =
        Arc::new(SummarizeFolder::new(preview_source));

    let opening_folders = Arc::new(StdOpeningFolders::new(
        dirs::cache_dir()
            .unwrap_or_else(std::env::temp_dir)
            .join("fithuner")
            .join("opened-from-servers"),
    ));
    let prepare_opening_folder: Arc<dyn PrepareOpeningFolderUseCase> =
        Arc::new(PrepareOpeningFolder::new(opening_folders.clone()));
    let open_downloaded_copy: Arc<dyn OpenDownloadedCopyUseCase> = Arc::new(
        OpenDownloadedCopy::new(opening_folders.clone(), Arc::new(SystemFileOpener)),
    );
    let clean_opening_folders: Arc<dyn CleanOpeningFoldersUseCase> = Arc::new(
        CleanOpeningFolders::new(opening_folders, Arc::new(SystemClock)),
    );

    let search_folder: Arc<dyn SearchFolderUseCase> =
        Arc::new(SearchFolder::new(Arc::new(StdFolderWalker)));
    let search_sessions =
        Arc::new(interface::tauri::folder_search::sessions::SearchSessions::default());

    let open_request_queue = Arc::new(Mutex::new(OpenRequestQueue::default()));
    let take_open_requests: Arc<dyn TakeOpenRequestsUseCase> =
        Arc::new(TakeOpenRequests::new(open_request_queue.clone()));

    let builder = ::tauri::Builder::default();
    #[cfg(desktop)]
    let builder = if single_instance_enabled() {
        builder.plugin(single_instance_plugin())
    } else {
        builder
    };
    let builder = builder
        .setup(move |app| {
            let queue: Arc<dyn QueueOpenRequestsUseCase> = Arc::new(QueueOpenRequests::new(
                open_request_queue,
                Arc::new(StdPathInspector),
                Arc::new(TauriOpenRequestsNotifier::new(app.handle().clone())),
            ));
            let working_directory = current_working_directory();
            let startup_arguments = std::env::args_os()
                .map(|argument| argument.to_string_lossy().into_owned())
                .collect();
            queue_arguments(queue.clone(), startup_arguments, working_directory);

            #[cfg(target_os = "linux")]
            if single_instance_enabled() {
                let default_file_manager: Arc<dyn DefaultFileManagerPort> =
                    Arc::new(GioDefaultFileManager);
                ::tauri::async_runtime::spawn(start_file_manager_service(
                    app.handle().clone(),
                    queue.clone(),
                    default_file_manager,
                ));
            }
            app.manage(queue);

            ::tauri::async_runtime::spawn_blocking(move || {
                if let Err(error) = clean_opening_folders.execute() {
                    log::warn!("Old copies opened from servers could not be removed: {error}");
                }
            });

            let update_source = Arc::new(TauriUpdateSource::new(app.handle().clone()));
            let restarter = Arc::new(TauriApplicationRestarter::new(app.handle().clone()));
            let check_for_update: Arc<dyn CheckForUpdateUseCase> =
                Arc::new(CheckForUpdate::new(update_source.clone()));
            let download_update: Arc<dyn DownloadUpdateUseCase> =
                Arc::new(DownloadUpdate::new(update_source.clone()));
            let install_update: Arc<dyn InstallUpdateUseCase> =
                Arc::new(InstallUpdate::new(update_source, restarter));
            let open_release_page: Arc<dyn OpenReleasePageUseCase> =
                Arc::new(OpenReleasePage::new(Arc::new(SystemLinkOpener)));

            let app_handle = app.handle().clone();
            let folder_watcher: Arc<dyn FolderWatcherPort> =
                match NotifyFolderWatcher::new(Arc::new(move |folder| {
                    let _ = app_handle.emit(
                        FOLDER_CHANGED_EVENT,
                        FolderChangedDto {
                            path: folder.to_string_lossy().into_owned(),
                        },
                    );
                })) {
                    Ok(watcher) => Arc::new(watcher),
                    Err(error) => {
                        log::warn!("Live folder updates are unavailable: {error}");
                        Arc::new(NoopFolderWatcher)
                    }
                };
            let update_watched_folders: Arc<dyn UpdateWatchedFoldersUseCase> =
                Arc::new(UpdateWatchedFolders::new(folder_watcher));

            let start_native_drag: Arc<dyn StartNativeDragUseCase> =
                Arc::new(StartNativeDrag::new(
                    Arc::new(StdEntryChecker),
                    Arc::new(OsDragAdapter::new(app.handle().clone())),
                ));

            app.manage(start_native_drag);
            app.manage(update_watched_folders);
            app.manage(check_for_update);
            app.manage(download_update);
            app.manage(install_update);
            let key_file_picker = Arc::new(TauriKeyFilePicker::new(app.handle().clone()));
            let pick_private_key_file: Arc<dyn PickPrivateKeyFileUseCase> =
                Arc::new(PickPrivateKeyFile::new(key_file_picker));
            app.manage(pick_private_key_file);
            app.manage(open_release_page);
            app.manage(Arc::new(DownloadInProgress::default()));
            Ok(())
        })
        .manage(list_directory)
        .manage(list_places)
        .manage(open_entry)
        .manage(create_entry)
        .manage(rename_entry)
        .manage(trash_entries)
        .manage(restore_entries)
        .manage(move_entries)
        .manage(delete_entries_permanently)
        .manage(transfer_entries)
        .manage(transfer_sessions)
        .manage(place_files_on_clipboard)
        .manage(read_clipboard_files)
        .manage(clear_cut_marker)
        .manage(load_settings)
        .manage(save_settings)
        .manage(read_text_preview)
        .manage(read_image_preview)
        .manage(summarize_folder)
        .manage(prepare_opening_folder)
        .manage(open_downloaded_copy)
        .manage(search_folder)
        .manage(search_sessions)
        .manage(is_trash_view_available)
        .manage(list_trash)
        .manage(restore_trashed_entries)
        .manage(purge_trashed_entries)
        .manage(open_system_trash)
        .manage(list_connections)
        .manage(save_connection)
        .manage(remove_connection)
        .manage(connect_to_server)
        .manage(trust_server)
        .manage(forget_server_identity)
        .manage(disconnect_from_server)
        .manage(take_open_requests);

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .invoke_handler(::tauri::generate_handler![
            interface::tauri::directory_browsing::commands::list_directory,
            interface::tauri::places::commands::list_places,
            interface::tauri::file_operations::commands::open_entry,
            interface::tauri::file_operations::commands::create_entry,
            interface::tauri::file_operations::commands::rename_entry,
            interface::tauri::file_operations::commands::trash_entries,
            interface::tauri::file_operations::commands::delete_entries_permanently,
            interface::tauri::file_operations::commands::move_entries,
            interface::tauri::file_operations::commands::restore_entries,
            interface::tauri::file_transfer::commands::start_transfer,
            interface::tauri::file_transfer::commands::cancel_transfer,
            interface::tauri::file_transfer::commands::resolve_conflict,
            interface::tauri::file_clipboard::commands::copy_files_to_clipboard,
            interface::tauri::file_clipboard::commands::read_clipboard_files,
            interface::tauri::file_clipboard::commands::clear_cut_marker,
            interface::tauri::settings::commands::load_settings,
            interface::tauri::settings::commands::save_settings,
            interface::tauri::file_preview::commands::read_text_preview,
            interface::tauri::file_preview::commands::read_image_preview,
            interface::tauri::file_preview::commands::summarize_folder,
            interface::tauri::file_operations::commands::prepare_opening_folder,
            interface::tauri::file_operations::commands::open_downloaded_copy,
            interface::tauri::app_updates::commands::check_for_update,
            interface::tauri::app_updates::commands::download_update,
            interface::tauri::app_updates::commands::install_update_and_restart,
            interface::tauri::app_updates::commands::open_release_page,
            interface::tauri::folder_search::commands::start_search,
            interface::tauri::folder_search::commands::cancel_search,
            interface::tauri::folder_watching::commands::watch_folders,
            interface::tauri::native_drag::commands::start_native_drag,
            interface::tauri::trash_bin::commands::is_trash_view_available,
            interface::tauri::trash_bin::commands::list_trash,
            interface::tauri::trash_bin::commands::restore_trashed_entries,
            interface::tauri::trash_bin::commands::purge_trashed_entries,
            interface::tauri::trash_bin::commands::open_system_trash,
            interface::tauri::remote_connections::commands::list_connections,
            interface::tauri::remote_connections::commands::pick_private_key_file,
            interface::tauri::remote_connections::commands::save_connection,
            interface::tauri::remote_connections::commands::remove_connection,
            interface::tauri::remote_connections::commands::connect_to_server,
            interface::tauri::remote_connections::commands::trust_server,
            interface::tauri::remote_connections::commands::forget_server_identity,
            interface::tauri::remote_connections::commands::disconnect_from_server,
            interface::tauri::open_requests::commands::take_open_requests
        ])
        .run(::tauri::generate_context!())
        .expect("error while running tauri application");
}

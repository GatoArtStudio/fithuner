use std::sync::Arc;

use tauri::State;

use super::dtos::{
    CommandErrorDto, ConnectOutcomeDto, ConnectionDto, ConnectionInputDto, ConnectionListItemDto,
};
use crate::domains::remote_connections::application::{
    ConnectToServerUseCase, DisconnectFromServerUseCase, ForgetServerIdentityUseCase,
    ListConnectionsUseCase, PickPrivateKeyFileUseCase, RemoveConnectionUseCase,
    SaveConnectionUseCase, TrustServerUseCase,
};
use crate::domains::remote_connections::domain::{ConnectionError, SecretText};
use crate::domains::shared_kernel::location::ConnectionId;

type CommandResult<T> = Result<T, CommandErrorDto>;

/// Every command runs on the blocking pool: a keyring prompt or a slow disk must not freeze the window.
/// The commands can overlap, so the use cases serialize their own reads and writes.
async fn run_blocking<T, F>(work: F) -> CommandResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, ConnectionError> + Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(result) => result.map_err(CommandErrorDto::from),
        Err(error) => Err(ConnectionError::Unexpected(error.to_string()).into()),
    }
}

#[tauri::command]
pub async fn list_connections(
    use_case: State<'_, Arc<dyn ListConnectionsUseCase>>,
) -> CommandResult<Vec<ConnectionListItemDto>> {
    let use_case = use_case.inner().clone();
    let items = run_blocking(move || use_case.execute()).await?;
    Ok(items.into_iter().map(Into::into).collect())
}

/// The private key the user picked in the dialog, or null when the dialog was cancelled.
#[tauri::command]
pub async fn pick_private_key_file(
    use_case: State<'_, Arc<dyn PickPrivateKeyFileUseCase>>,
) -> CommandResult<Option<String>> {
    let use_case = use_case.inner().clone();
    run_blocking(move || use_case.execute()).await
}

#[tauri::command]
pub async fn save_connection(
    use_case: State<'_, Arc<dyn SaveConnectionUseCase>>,
    connection: ConnectionInputDto,
) -> CommandResult<ConnectionDto> {
    let (id, details) = connection.into_parts();
    let id = id.as_deref().map(parse_connection_id).transpose()?;
    let use_case = use_case.inner().clone();
    let profile = run_blocking(move || use_case.execute(id, details)).await?;
    Ok(ConnectionDto::from(&profile))
}

#[tauri::command]
pub async fn remove_connection(
    use_case: State<'_, Arc<dyn RemoveConnectionUseCase>>,
    connection_id: String,
) -> CommandResult<()> {
    let id = parse_connection_id(&connection_id)?;
    let use_case = use_case.inner().clone();
    run_blocking(move || use_case.execute(&id)).await
}

/// The login waits for the network, so it is on the blocking pool as well.
#[tauri::command]
pub async fn connect_to_server(
    use_case: State<'_, Arc<dyn ConnectToServerUseCase>>,
    connection_id: String,
    secret: Option<String>,
    remember: bool,
) -> CommandResult<ConnectOutcomeDto> {
    let id = parse_connection_id(&connection_id)?;
    let secret = secret.filter(|text| !text.is_empty()).map(SecretText::new);
    let use_case = use_case.inner().clone();
    let outcome = run_blocking(move || use_case.execute(&id, secret, remember)).await?;
    Ok(outcome.into())
}

#[tauri::command]
pub async fn trust_server(
    use_case: State<'_, Arc<dyn TrustServerUseCase>>,
    connection_id: String,
    fingerprint: String,
) -> CommandResult<()> {
    let id = parse_connection_id(&connection_id)?;
    let use_case = use_case.inner().clone();
    run_blocking(move || use_case.execute(&id, &fingerprint)).await
}

#[tauri::command]
pub async fn forget_server_identity(
    use_case: State<'_, Arc<dyn ForgetServerIdentityUseCase>>,
    connection_id: String,
) -> CommandResult<()> {
    let id = parse_connection_id(&connection_id)?;
    let use_case = use_case.inner().clone();
    run_blocking(move || use_case.execute(&id)).await
}

#[tauri::command]
pub async fn disconnect_from_server(
    use_case: State<'_, Arc<dyn DisconnectFromServerUseCase>>,
    connection_id: String,
) -> CommandResult<()> {
    let id = parse_connection_id(&connection_id)?;
    let use_case = use_case.inner().clone();
    run_blocking(move || use_case.execute(&id)).await
}

/// A malformed id cannot name a saved connection, so it is reported as one that does not exist.
fn parse_connection_id(text: &str) -> CommandResult<ConnectionId> {
    ConnectionId::parse(text).map_err(|_| ConnectionError::NotFound.into())
}

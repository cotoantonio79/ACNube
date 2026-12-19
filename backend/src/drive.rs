use std::path::Path as FilePath;

use axum::{
    Json, Router,
    extract::{Multipart, Path, Query, State},
    http::{HeaderValue, StatusCode, header},
    response::Response,
    routing::{get, patch},
};
use chrono::{DateTime, Utc};
use mime_guess::from_path as mime_from_path;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, PgPool};
use tokio::io::AsyncWriteExt;
use tokio_util::io::ReaderStream;
use unicode_normalization::UnicodeNormalization;
use uuid::Uuid;

use crate::{
    AppState,
    auth::{AuthUser, find_user},
    error::{AppError, AppResult, is_unique_violation},
    extract::ApiJson,
};

pub const ROOT_NAME: &str = "Mi ACNube";
const MAX_NAME_CHARS: usize = 255;
const FORBIDDEN_NAME_CHARS: &[char] = &['/', '\\', '<', '>', ':', '"', '|', '?', '*'];
// En `filename*` se dejan legibles los caracteres unreserved de RFC 5987.
const HEADER_ENCODE_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'.')
    .remove(b'-')
    .remove(b'_')
    .remove(b'~');

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/drive", get(list_drive))
        .route("/folders", get(list_folders).post(create_folder))
        .route("/items/{id}", patch(update_item).delete(delete_item))
        .route("/files/{id}/download", get(download_file))
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct DriveItem {
    pub id: Uuid,
    pub parent_id: Option<Uuid>,
    pub kind: String,
    pub name: String,
    pub mime_type: Option<String>,
    pub size_bytes: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, FromRow, Serialize)]
pub struct Breadcrumb {
    pub id: Uuid,
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct StorageInfo {
    pub used_bytes: i64,
    pub quota_bytes: i64,
}

#[derive(Debug, Serialize)]
pub struct DriveResponse {
    pub folder: DriveItem,
    pub breadcrumbs: Vec<Breadcrumb>,
    pub items: Vec<DriveItem>,
    pub storage: StorageInfo,
}

#[derive(Debug, Serialize)]
pub struct ItemResponse {
    pub item: DriveItem,
}

#[derive(Debug, FromRow, Serialize)]
pub struct FolderSummary {
    pub id: Uuid,
    pub parent_id: Option<Uuid>,
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct FoldersResponse {
    pub folders: Vec<FolderSummary>,
}

#[derive(Debug, Deserialize)]
pub struct DriveQuery {
    folder_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateFolderInput {
    name: String,
    parent_id: Option<Uuid>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateItemInput {
    name: Option<String>,
    parent_id: Option<Uuid>,
}

#[derive(FromRow)]
struct UserStorage {
    used_bytes: i64,
    quota_bytes: i64,
}

/// Lista una carpeta, sus migas de pan y la cuota actualizada.
pub async fn list_drive(
    State(state): State<AppState>,
    user: AuthUser,
    Query(query): Query<DriveQuery>,
) -> AppResult<Json<DriveResponse>> {
    let folder_id = parse_optional_id(query.folder_id.as_deref())?;
    let folder = resolve_folder(&state.pool, user.user_id, folder_id).await?;

    let breadcrumbs = sqlx::query_as::<_, Breadcrumb>(
        "WITH RECURSIVE chain AS (
             SELECT id, parent_id, name, 0 AS depth
             FROM drive_items WHERE id = $1 AND owner_id = $2
             UNION ALL
             SELECT parent.id, parent.parent_id, parent.name, chain.depth + 1
             FROM drive_items parent
             JOIN chain ON parent.id = chain.parent_id
             WHERE parent.owner_id = $2
         )
         SELECT id, name FROM chain ORDER BY depth DESC",
    )
    .bind(folder.id)
    .bind(user.user_id)
    .fetch_all(&state.pool)
    .await?;

    let items = sqlx::query_as::<_, DriveItem>(
        "SELECT id, parent_id, kind, name, mime_type, size_bytes, created_at, updated_at
         FROM drive_items
         WHERE owner_id = $1 AND parent_id = $2
         ORDER BY (kind = 'folder') DESC, lower(name), name",
    )
    .bind(user.user_id)
    .bind(folder.id)
    .fetch_all(&state.pool)
    .await?;

    let account = find_user(&state, user.user_id).await?;
    Ok(Json(DriveResponse {
        folder,
        breadcrumbs,
        items,
        storage: StorageInfo {
            used_bytes: account.used_bytes,
            quota_bytes: account.quota_bytes,
        },
    }))
}

/// Devuelve las carpetas del usuario para el selector de destino.
pub async fn list_folders(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<FoldersResponse>> {
    let folders = sqlx::query_as::<_, FolderSummary>(
        "SELECT id, parent_id, name
         FROM drive_items
         WHERE owner_id = $1 AND kind = 'folder'
         ORDER BY lower(name), id",
    )
    .bind(user.user_id)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(FoldersResponse { folders }))
}

pub async fn create_folder(
    State(state): State<AppState>,
    user: AuthUser,
    ApiJson(input): ApiJson<CreateFolderInput>,
) -> AppResult<(StatusCode, Json<ItemResponse>)> {
    let name = normalize_item_name(&input.name)?;
    let parent = resolve_folder(&state.pool, user.user_id, input.parent_id).await?;
    let item_id = Uuid::new_v4();

    let result = sqlx::query_as::<_, DriveItem>(
        "INSERT INTO drive_items (id, owner_id, parent_id, kind, name)
         VALUES ($1, $2, $3, 'folder', $4)
         RETURNING id, parent_id, kind, name, mime_type, size_bytes, created_at, updated_at",
    )
    .bind(item_id)
    .bind(user.user_id)
    .bind(parent.id)
    .bind(&name)
    .fetch_one(&state.pool)
    .await;

    let item = match result {
        Ok(item) => item,
        Err(error) if is_unique_violation(&error) => return Err(AppError::NameConflict),
        Err(error) => return Err(error.into()),
    };
    Ok((StatusCode::CREATED, Json(ItemResponse { item })))
}

/// Renombra y/o mueve un elemento. La raíz nunca se modifica.
pub async fn update_item(
    State(state): State<AppState>,
    user: AuthUser,
    Path(raw_id): Path<String>,
    ApiJson(input): ApiJson<UpdateItemInput>,
) -> AppResult<Json<ItemResponse>> {
    let item_id = parse_item_id(&raw_id)?;
    let new_name = input.name.as_deref().map(normalize_item_name).transpose()?;
    if new_name.is_none() && input.parent_id.is_none() {
        return Err(AppError::bad_request(
            "Indica un nombre nuevo o una carpeta de destino",
        ));
    }

    let mut transaction = state.pool.begin().await?;
    let current = sqlx::query_as::<_, DriveItem>(
        "SELECT id, parent_id, kind, name, mime_type, size_bytes, created_at, updated_at
         FROM drive_items WHERE id = $1 AND owner_id = $2 FOR UPDATE",
    )
    .bind(item_id)
    .bind(user.user_id)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or_else(|| AppError::not_found("El elemento no existe"))?;

    if current.parent_id.is_none() {
        return Err(AppError::InvalidOperation(
            "La carpeta raíz no se puede renombrar ni mover".to_string(),
        ));
    }

    if let Some(target_parent_id) = input.parent_id {
        let target = sqlx::query_as::<_, DriveItem>(
            "SELECT id, parent_id, kind, name, mime_type, size_bytes, created_at, updated_at
             FROM drive_items
             WHERE id = $1 AND owner_id = $2 AND kind = 'folder'",
        )
        .bind(target_parent_id)
        .bind(user.user_id)
        .fetch_optional(&mut *transaction)
        .await?
        .ok_or_else(|| AppError::not_found("La carpeta de destino no existe"))?;

        if current.kind == "folder" {
            let would_create_cycle: bool = sqlx::query_scalar(
                "WITH RECURSIVE ancestors AS (
                     SELECT id, parent_id
                     FROM drive_items WHERE id = $1 AND owner_id = $2
                     UNION ALL
                     SELECT parent.id, parent.parent_id
                     FROM drive_items parent
                     JOIN ancestors ON parent.id = ancestors.parent_id
                     WHERE parent.owner_id = $2
                 )
                 SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = $3)",
            )
            .bind(target.id)
            .bind(user.user_id)
            .bind(item_id)
            .fetch_one(&mut *transaction)
            .await?;

            if would_create_cycle {
                return Err(AppError::InvalidOperation(
                    "No se puede mover una carpeta dentro de sí misma o de una subcarpeta"
                        .to_string(),
                ));
            }
        }
    }

    let final_name = new_name.unwrap_or(current.name);
    let final_parent_id = input.parent_id.or(current.parent_id);

    let result = sqlx::query_as::<_, DriveItem>(
        "UPDATE drive_items
         SET name = $1, parent_id = $2, updated_at = now()
         WHERE id = $3 AND owner_id = $4
         RETURNING id, parent_id, kind, name, mime_type, size_bytes, created_at, updated_at",
    )
    .bind(&final_name)
    .bind(final_parent_id)
    .bind(item_id)
    .bind(user.user_id)
    .fetch_one(&mut *transaction)
    .await;

    let item = match result {
        Ok(item) => item,
        Err(error) if is_unique_violation(&error) => return Err(AppError::NameConflict),
        Err(error) => return Err(error.into()),
    };
    transaction.commit().await?;
    Ok(Json(ItemResponse { item }))
}

/// Elimina definitivamente un archivo o una carpeta con todo su contenido.
pub async fn delete_item(
    State(state): State<AppState>,
    user: AuthUser,
    Path(raw_id): Path<String>,
) -> AppResult<StatusCode> {
    let item_id = parse_item_id(&raw_id)?;
    let mut transaction = state.pool.begin().await?;

    // Bloquear al usuario serializa borrados y subidas que cambian la cuota.
    let _: (i64,) = sqlx::query_as("SELECT used_bytes FROM users WHERE id = $1 FOR UPDATE")
        .bind(user.user_id)
        .fetch_one(&mut *transaction)
        .await?;

    let parent_id: Option<Option<Uuid>> = sqlx::query_scalar(
        "SELECT parent_id FROM drive_items
         WHERE id = $1 AND owner_id = $2 FOR UPDATE",
    )
    .bind(item_id)
    .bind(user.user_id)
    .fetch_optional(&mut *transaction)
    .await?;

    let Some(parent_id) = parent_id else {
        return Err(AppError::not_found("El elemento no existe"));
    };
    if parent_id.is_none() {
        return Err(AppError::InvalidOperation(
            "La carpeta raíz no se puede eliminar".to_string(),
        ));
    }

    let total_bytes: i64 = sqlx::query_scalar(
        "WITH RECURSIVE subtree AS (
             SELECT id, size_bytes
             FROM drive_items WHERE id = $1 AND owner_id = $2
             UNION ALL
             SELECT child.id, child.size_bytes
             FROM drive_items child
             JOIN subtree ON child.parent_id = subtree.id
             WHERE child.owner_id = $2
         )
         SELECT COALESCE(SUM(size_bytes), 0)::bigint FROM subtree",
    )
    .bind(item_id)
    .bind(user.user_id)
    .fetch_one(&mut *transaction)
    .await?;

    let blob_keys: Vec<Uuid> = sqlx::query_scalar(
        "WITH RECURSIVE subtree AS (
             SELECT id, blob_key
             FROM drive_items WHERE id = $1 AND owner_id = $2
             UNION ALL
             SELECT child.id, child.blob_key
             FROM drive_items child
             JOIN subtree ON child.parent_id = subtree.id
             WHERE child.owner_id = $2
         )
         SELECT blob_key FROM subtree WHERE blob_key IS NOT NULL",
    )
    .bind(item_id)
    .bind(user.user_id)
    .fetch_all(&mut *transaction)
    .await?;

    sqlx::query("DELETE FROM drive_items WHERE id = $1 AND owner_id = $2")
        .bind(item_id)
        .bind(user.user_id)
        .execute(&mut *transaction)
        .await?;
    sqlx::query(
        "UPDATE users
         SET used_bytes = GREATEST(used_bytes - $1, 0), updated_at = now()
         WHERE id = $2",
    )
    .bind(total_bytes)
    .bind(user.user_id)
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;

    // Si un borrado físico falla, la limpieza de huérfanos lo retirará después.
    for blob_key in blob_keys {
        state.storage.remove_blob(blob_key).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Recibe un único archivo en el campo multipart `file`.
pub async fn upload_file(
    State(state): State<AppState>,
    user: AuthUser,
    Query(query): Query<DriveQuery>,
    mut multipart: Multipart,
) -> AppResult<(StatusCode, Json<ItemResponse>)> {
    let folder_id = parse_optional_id(query.folder_id.as_deref())?;
    let folder = resolve_folder(&state.pool, user.user_id, folder_id).await?;

    let temp_path = state.storage.new_temp_path();
    let saved = save_upload_to_temp(&state, &mut multipart, &temp_path).await;
    let (name, size_bytes) = match saved {
        Ok(saved) => saved,
        Err(error) => {
            state.storage.remove_temp(&temp_path).await;
            return Err(error);
        }
    };

    let blob_key = Uuid::new_v4();
    if let Err(error) = state.storage.commit_temp(&temp_path, blob_key).await {
        state.storage.remove_temp(&temp_path).await;
        state.storage.remove_blob(blob_key).await;
        return Err(error.into());
    }

    let mime_type = mime_from_path(&name)
        .first_or_octet_stream()
        .essence_str()
        .to_string();

    let result = insert_file(
        &state,
        user.user_id,
        folder.id,
        &name,
        &mime_type,
        size_bytes,
        blob_key,
    )
    .await;

    match result {
        Ok(item) => Ok((StatusCode::CREATED, Json(ItemResponse { item }))),
        Err(error) => {
            // La base de datos nunca llegó a confirmar este blob.
            state.storage.remove_blob(blob_key).await;
            Err(error)
        }
    }
}

async fn save_upload_to_temp(
    state: &AppState,
    multipart: &mut Multipart,
    temp_path: &FilePath,
) -> AppResult<(String, i64)> {
    let mut file = tokio::fs::File::create(temp_path).await?;
    let mut saved_name: Option<String> = None;
    let mut size_bytes = 0_i64;
    let max_bytes = state.config.max_upload_bytes;
    let limit_mib = (max_bytes + 1024 * 1024 - 1) / (1024 * 1024);

    while let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|error| multipart_error(error, limit_mib))?
    {
        if field.name() != Some("file") {
            continue;
        }
        if saved_name.is_some() {
            return Err(AppError::bad_request(
                "Solo se puede subir un archivo por solicitud",
            ));
        }

        let raw_name = field
            .file_name()
            .map(str::to_string)
            .ok_or_else(|| AppError::bad_request("El archivo necesita un nombre"))?;
        let name = normalize_item_name(client_basename(&raw_name))?;

        while let Some(chunk) = field
            .chunk()
            .await
            .map_err(|error| multipart_error(error, limit_mib))?
        {
            size_bytes = size_bytes.saturating_add(chunk.len() as i64);
            if size_bytes > max_bytes {
                return Err(AppError::file_too_large(limit_mib));
            }
            file.write_all(&chunk).await?;
        }
        saved_name = Some(name);
    }

    file.flush().await?;
    drop(file);

    let name = saved_name
        .ok_or_else(|| AppError::bad_request("Selecciona un archivo en el campo «file»"))?;
    Ok((name, size_bytes))
}

fn multipart_error(error: axum::extract::multipart::MultipartError, limit_mib: i64) -> AppError {
    if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
        AppError::file_too_large(limit_mib)
    } else {
        tracing::warn!(%error, "Solicitud multipart inválida");
        AppError::bad_request("No se pudo leer el archivo enviado")
    }
}

async fn insert_file(
    state: &AppState,
    owner_id: Uuid,
    folder_id: Uuid,
    name: &str,
    mime_type: &str,
    size_bytes: i64,
    blob_key: Uuid,
) -> AppResult<DriveItem> {
    let mut transaction = state.pool.begin().await?;
    let account = sqlx::query_as::<_, UserStorage>(
        "SELECT used_bytes, quota_bytes FROM users WHERE id = $1 FOR UPDATE",
    )
    .bind(owner_id)
    .fetch_one(&mut *transaction)
    .await?;

    let exceeds_quota = account
        .used_bytes
        .checked_add(size_bytes)
        .is_none_or(|total| total > account.quota_bytes);
    if exceeds_quota {
        return Err(AppError::quota_exceeded());
    }

    let item_id = Uuid::new_v4();
    let result = sqlx::query_as::<_, DriveItem>(
        "INSERT INTO drive_items
             (id, owner_id, parent_id, kind, name, mime_type, size_bytes, blob_key)
         VALUES ($1, $2, $3, 'file', $4, $5, $6, $7)
         RETURNING id, parent_id, kind, name, mime_type, size_bytes, created_at, updated_at",
    )
    .bind(item_id)
    .bind(owner_id)
    .bind(folder_id)
    .bind(name)
    .bind(mime_type)
    .bind(size_bytes)
    .bind(blob_key)
    .fetch_one(&mut *transaction)
    .await;

    let item = match result {
        Ok(item) => item,
        Err(error) if is_unique_violation(&error) => return Err(AppError::NameConflict),
        Err(error) => return Err(error.into()),
    };

    sqlx::query("UPDATE users SET used_bytes = used_bytes + $1, updated_at = now() WHERE id = $2")
        .bind(size_bytes)
        .bind(owner_id)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;
    Ok(item)
}

pub async fn download_file(
    State(state): State<AppState>,
    user: AuthUser,
    Path(raw_id): Path<String>,
) -> AppResult<Response> {
    let file_id = parse_item_id(&raw_id)?;
    let item = sqlx::query_as::<_, DriveItem>(
        "SELECT id, parent_id, kind, name, mime_type, size_bytes, created_at, updated_at
         FROM drive_items
         WHERE id = $1 AND owner_id = $2 AND kind = 'file'",
    )
    .bind(file_id)
    .bind(user.user_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("El archivo no existe"))?;

    let blob_key: Uuid = sqlx::query_scalar(
        "SELECT blob_key FROM drive_items WHERE id = $1 AND owner_id = $2 AND blob_key IS NOT NULL",
    )
    .bind(file_id)
    .bind(user.user_id)
    .fetch_one(&state.pool)
    .await?;

    let file = state.storage.open_blob(blob_key).await.map_err(|error| {
        tracing::error!(%error, %blob_key, "El archivo no existe en storage");
        AppError::Internal
    })?;

    let stream = ReaderStream::new(file);
    let mut response = Response::new(axum::body::Body::from_stream(stream));
    *response.status_mut() = StatusCode::OK;
    let headers = response.headers_mut();
    let mime_type = item
        .mime_type
        .as_deref()
        .unwrap_or("application/octet-stream");
    let content_type = HeaderValue::from_str(mime_type)
        .unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream"));
    let disposition =
        HeaderValue::from_str(&content_disposition(&item.name)).map_err(|_| AppError::Internal)?;
    let length =
        HeaderValue::from_str(&item.size_bytes.to_string()).map_err(|_| AppError::Internal)?;

    headers.insert(header::CONTENT_TYPE, content_type);
    headers.insert(header::CONTENT_DISPOSITION, disposition);
    headers.insert(header::CONTENT_LENGTH, length);
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    headers.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    Ok(response)
}

async fn resolve_folder(
    pool: &PgPool,
    owner_id: Uuid,
    folder_id: Option<Uuid>,
) -> AppResult<DriveItem> {
    let folder =
        match folder_id {
            Some(id) => sqlx::query_as::<_, DriveItem>(
                "SELECT id, parent_id, kind, name, mime_type, size_bytes, created_at, updated_at
                 FROM drive_items
                 WHERE id = $1 AND owner_id = $2 AND kind = 'folder'",
            )
            .bind(id)
            .bind(owner_id)
            .fetch_optional(pool)
            .await?,
            None => sqlx::query_as::<_, DriveItem>(
                "SELECT id, parent_id, kind, name, mime_type, size_bytes, created_at, updated_at
                 FROM drive_items
                 WHERE owner_id = $1 AND parent_id IS NULL AND kind = 'folder'",
            )
            .bind(owner_id)
            .fetch_optional(pool)
            .await?,
        };
    folder.ok_or_else(|| AppError::not_found("La carpeta no existe"))
}

fn parse_optional_id(raw: Option<&str>) -> AppResult<Option<Uuid>> {
    raw.filter(|value| !value.trim().is_empty())
        .map(|value| {
            Uuid::parse_str(value)
                .map_err(|_| AppError::bad_request("El identificador de carpeta no es válido"))
        })
        .transpose()
}

fn parse_item_id(raw: &str) -> AppResult<Uuid> {
    Uuid::parse_str(raw).map_err(|_| AppError::not_found("El elemento no existe"))
}

/// Normaliza, recorta y valida un nombre visible de archivo o carpeta.
pub fn normalize_item_name(raw: &str) -> AppResult<String> {
    let normalized: String = raw.nfc().collect();
    let name = normalized.trim();
    let length = name.chars().count();

    if length == 0 || length > MAX_NAME_CHARS {
        return Err(AppError::bad_request(format!(
            "El nombre debe tener entre 1 y {MAX_NAME_CHARS} caracteres"
        )));
    }
    if name.ends_with('.') {
        return Err(AppError::bad_request(
            "El nombre no puede terminar en punto",
        ));
    }
    if name
        .chars()
        .any(|character| character.is_control() || FORBIDDEN_NAME_CHARS.contains(&character))
    {
        return Err(AppError::bad_request(
            "El nombre contiene caracteres no permitidos",
        ));
    }
    Ok(name.to_string())
}

fn client_basename(raw: &str) -> &str {
    raw.rsplit(['/', '\\']).next().unwrap_or(raw)
}

fn content_disposition(filename: &str) -> String {
    let ascii_fallback: String = filename
        .chars()
        .map(|character| {
            if character.is_ascii_graphic()
                && character != '"'
                && character != '\\'
                && character != ';'
                || character == ' '
            {
                character
            } else {
                '_'
            }
        })
        .collect();
    let ascii_fallback = if ascii_fallback.trim().is_empty() {
        "archivo".to_string()
    } else {
        ascii_fallback
    };
    let encoded = utf8_percent_encode(filename, HEADER_ENCODE_SET);
    format!("attachment; filename=\"{ascii_fallback}\"; filename*=UTF-8''{encoded}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn item_names_are_normalized_and_protected() {
        assert_eq!(normalize_item_name("  carpeta  ").unwrap(), "carpeta");
        assert_eq!(normalize_item_name("cafe\u{301}").unwrap(), "café");
        assert!(normalize_item_name("").is_err());
        assert!(normalize_item_name("..").is_err());
        assert!(normalize_item_name("carpeta/otra").is_err());
        assert!(normalize_item_name("con\u{0000}nul").is_err());
        assert!(normalize_item_name(&"x".repeat(256)).is_err());
    }

    #[test]
    fn upload_paths_use_only_the_client_basename() {
        assert_eq!(client_basename("C:\\fakepath\\foto.png"), "foto.png");
        assert_eq!(client_basename("documento.pdf"), "documento.pdf");
    }

    #[test]
    fn download_header_has_ascii_and_utf8_names() {
        let header = content_disposition("diseño final.pdf");
        assert!(header.starts_with("attachment; filename=\"dise_o final.pdf\"; filename*=UTF-8''"));
        assert!(!header.contains('\r'));
        assert!(!header.contains('\n'));
    }
}

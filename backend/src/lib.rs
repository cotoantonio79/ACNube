pub mod auth;
pub mod config;
pub mod drive;
pub mod error;
pub mod extract;
pub mod storage;

use std::{collections::HashSet, sync::Arc, time::Duration};

use axum::{
    Json, Router,
    extract::{Request, State},
    http::{HeaderName, HeaderValue, Method, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::Serialize;
use sqlx::{PgPool, postgres::PgPoolOptions};
use tower_http::{
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
    trace::TraceLayer,
};
use uuid::Uuid;

use crate::{
    config::Config,
    error::{AppError, AppResult},
    storage::Storage,
};

const ORPHAN_GRACE_PERIOD: Duration = Duration::from_secs(60 * 60);

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
    pub storage: Storage,
}

impl AppState {
    /// Conecta a PostgreSQL, aplica migraciones y prepara el almacenamiento.
    pub async fn connect(config: Config) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let pool = PgPoolOptions::new()
            .max_connections(10)
            .connect(&config.database_url)
            .await?;

        sqlx::migrate!("./migrations").run(&pool).await?;

        let storage = Storage::new(&config.storage_dir).await?;
        prepare_database(&pool).await;
        cleanup_storage_orphans(&pool, &storage).await;

        Ok(Self {
            pool,
            config: Arc::new(config),
            storage,
        })
    }
}

async fn prepare_database(pool: &PgPool) {
    if let Err(error) = sqlx::query("DELETE FROM sessions WHERE expires_at <= now()")
        .execute(pool)
        .await
    {
        tracing::warn!(%error, "No se pudieron limpiar las sesiones caducadas");
    }
}

async fn cleanup_storage_orphans(pool: &PgPool, storage: &Storage) {
    let referenced = match sqlx::query_scalar::<_, Uuid>(
        "SELECT blob_key FROM drive_items WHERE blob_key IS NOT NULL",
    )
    .fetch_all(pool)
    .await
    {
        Ok(keys) => keys.into_iter().collect::<HashSet<_>>(),
        Err(error) => {
            tracing::warn!(%error, "No se pudo comprobar qué blobs están en uso");
            return;
        }
    };

    match storage
        .cleanup_orphans(&referenced, ORPHAN_GRACE_PERIOD)
        .await
    {
        Ok(removed) if removed > 0 => {
            tracing::info!(removed, "Se limpiaron archivos huérfanos de storage");
        }
        Ok(_) => {}
        Err(error) => tracing::warn!(%error, "No se pudo limpiar storage"),
    }
}

pub fn build_router(state: AppState) -> Router {
    let upload_body_limit = (state.config.max_upload_bytes as usize).saturating_add(1024 * 1024);
    let upload_route = Router::new()
        .route("/files", post(drive::upload_file))
        .layer(axum::extract::DefaultBodyLimit::max(upload_body_limit));

    let api = Router::new()
        .route("/health", get(health))
        .merge(auth::routes())
        .merge(drive::routes())
        .merge(upload_route)
        .fallback(api_not_found)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            require_allowed_origin,
        ));

    let static_dir = state.config.static_dir.clone();
    let static_files =
        ServeDir::new(&static_dir).not_found_service(ServeFile::new(static_dir.join("index.html")));

    Router::new()
        .nest("/api", api)
        .fallback_service(static_files)
        .layer(SetResponseHeaderLayer::overriding(
            HeaderName::from_static("x-content-type-options"),
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            HeaderName::from_static("x-frame-options"),
            HeaderValue::from_static("DENY"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            HeaderName::from_static("referrer-policy"),
            HeaderValue::from_static("no-referrer"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
                 img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; \
                 object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
            ),
        ))
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

async fn require_allowed_origin(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> Response {
    let changes_state = matches!(
        *request.method(),
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    );
    if changes_state {
        let origin = request
            .headers()
            .get(header::ORIGIN)
            .and_then(|value| value.to_str().ok());
        if !auth::origin_is_allowed(origin, &state.config.allowed_origins) {
            return AppError::ForbiddenOrigin.into_response();
        }
    }
    next.run(request).await
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
}

async fn health(State(state): State<AppState>) -> AppResult<Json<HealthResponse>> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await?;
    Ok(Json(HealthResponse { status: "ok" }))
}

async fn api_not_found() -> AppError {
    AppError::not_found("La ruta de la API no existe")
}

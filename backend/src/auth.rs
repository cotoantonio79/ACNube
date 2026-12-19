use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString, rand_core::OsRng},
};
use axum::{
    Json, Router,
    extract::{FromRequestParts, State},
    http::{StatusCode, request::Parts},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use chrono::{DateTime, Utc};
use cookie::time::Duration as CookieDuration;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::FromRow;
use unicode_normalization::UnicodeNormalization;
use uuid::Uuid;

use crate::{
    AppState,
    error::{AppError, AppResult, is_unique_violation},
    extract::ApiJson,
};

pub const SESSION_COOKIE: &str = "acnube_session";
const MIN_PASSWORD_CHARS: usize = 8;
const MAX_PASSWORD_CHARS: usize = 128;
const MAX_EMAIL_BYTES: usize = 254;
const MAX_DISPLAY_NAME_CHARS: usize = 80;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/auth/register", post(register))
        .route("/auth/login", post(login))
        .route("/auth/logout", post(logout))
        .route("/auth/me", get(me))
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct UserView {
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
    pub quota_bytes: i64,
    pub used_bytes: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct UserResponse {
    pub user: UserView,
}

#[derive(Deserialize)]
pub struct RegisterInput {
    pub email: String,
    pub display_name: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct LoginInput {
    pub email: String,
    pub password: String,
}

#[derive(FromRow)]
struct LoginUser {
    id: Uuid,
    email: String,
    display_name: String,
    password_hash: String,
    quota_bytes: i64,
    used_bytes: i64,
    created_at: DateTime<Utc>,
}

/// Usuario autenticado a partir de la cookie de sesión.
#[derive(Debug, Clone, Copy)]
pub struct AuthUser {
    pub user_id: Uuid,
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_headers(&parts.headers);
        let Some(cookie) = jar.get(SESSION_COOKIE) else {
            return Err(AppError::Unauthenticated(
                "Inicia sesión para continuar".to_string(),
            ));
        };

        let token_hash = hash_token(cookie.value());
        let user_id: Option<Uuid> = sqlx::query_scalar(
            "SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()",
        )
        .bind(token_hash.to_vec())
        .fetch_optional(&state.pool)
        .await?;

        user_id.map(|user_id| Self { user_id }).ok_or_else(|| {
            AppError::Unauthenticated("La sesión no es válida o ha caducado".to_string())
        })
    }
}

pub async fn register(
    State(state): State<AppState>,
    jar: CookieJar,
    ApiJson(input): ApiJson<RegisterInput>,
) -> AppResult<Response> {
    let email = normalize_email(&input.email)?;
    let display_name = normalize_display_name(&input.display_name)?;
    validate_password(&input.password)?;
    let password_hash = hash_password(&input.password)?;

    let user_id = Uuid::new_v4();
    let root_id = Uuid::new_v4();
    let (session_id, token, token_hash, expires_at) = new_session(&state);
    let mut transaction = state.pool.begin().await?;

    let created_at: DateTime<Utc> = sqlx::query_scalar(
        "INSERT INTO users (id, email, display_name, password_hash, quota_bytes)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING created_at",
    )
    .bind(user_id)
    .bind(&email)
    .bind(&display_name)
    .bind(&password_hash)
    .bind(state.config.quota_bytes)
    .fetch_one(&mut *transaction)
    .await
    .map_err(|error| {
        if is_unique_violation(&error) {
            AppError::EmailTaken
        } else {
            error.into()
        }
    })?;

    sqlx::query(
        "INSERT INTO drive_items (id, owner_id, parent_id, kind, name)
         VALUES ($1, $2, NULL, 'folder', $3)",
    )
    .bind(root_id)
    .bind(user_id)
    .bind(crate::drive::ROOT_NAME)
    .execute(&mut *transaction)
    .await?;

    sqlx::query(
        "INSERT INTO sessions (id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)",
    )
    .bind(session_id)
    .bind(user_id)
    .bind(token_hash)
    .bind(expires_at)
    .execute(&mut *transaction)
    .await?;

    transaction.commit().await?;

    let user = UserView {
        id: user_id,
        email,
        display_name,
        quota_bytes: state.config.quota_bytes,
        used_bytes: 0,
        created_at,
    };

    Ok((
        StatusCode::CREATED,
        jar.add(session_cookie(&state, token)),
        Json(UserResponse { user }),
    )
        .into_response())
}

pub async fn login(
    State(state): State<AppState>,
    jar: CookieJar,
    ApiJson(input): ApiJson<LoginInput>,
) -> AppResult<Response> {
    let email = input.email.trim().to_lowercase();
    let user = sqlx::query_as::<_, LoginUser>(
        "SELECT id, email, display_name, password_hash, quota_bytes, used_bytes, created_at
         FROM users WHERE email = $1",
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await?;

    let Some(user) = user else {
        return Err(invalid_credentials());
    };
    if !verify_password(&input.password, &user.password_hash) {
        return Err(invalid_credentials());
    }

    let (session_id, token, token_hash, expires_at) = new_session(&state);
    sqlx::query(
        "INSERT INTO sessions (id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)",
    )
    .bind(session_id)
    .bind(user.id)
    .bind(token_hash)
    .bind(expires_at)
    .execute(&state.pool)
    .await?;

    let user = UserView {
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        quota_bytes: user.quota_bytes,
        used_bytes: user.used_bytes,
        created_at: user.created_at,
    };

    Ok((
        jar.add(session_cookie(&state, token)),
        Json(UserResponse { user }),
    )
        .into_response())
}

pub async fn logout(State(state): State<AppState>, jar: CookieJar) -> Response {
    if let Some(cookie) = jar.get(SESSION_COOKIE) {
        let token_hash = hash_token(cookie.value());
        if let Err(error) = sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
            .bind(token_hash.to_vec())
            .execute(&state.pool)
            .await
        {
            tracing::warn!(%error, "No se pudo borrar la sesión en PostgreSQL");
        }
    }

    let jar = jar.add(expired_session_cookie(&state));
    (jar, StatusCode::NO_CONTENT).into_response()
}

pub async fn me(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<UserResponse>> {
    let user = find_user(&state, user.user_id).await?;
    Ok(Json(UserResponse { user }))
}

pub async fn find_user(state: &AppState, user_id: Uuid) -> AppResult<UserView> {
    let user = sqlx::query_as::<_, UserView>(
        "SELECT id, email, display_name, quota_bytes, used_bytes, created_at
         FROM users WHERE id = $1",
    )
    .bind(user_id)
    .fetch_optional(&state.pool)
    .await?;

    user.ok_or_else(|| AppError::Unauthenticated("La cuenta ya no existe".to_string()))
}

fn invalid_credentials() -> AppError {
    AppError::InvalidCredentials("Correo o contraseña incorrectos".to_string())
}

fn new_session(state: &AppState) -> (Uuid, String, Vec<u8>, DateTime<Utc>) {
    let session_id = Uuid::new_v4();
    let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let token_hash = hash_token(&token).to_vec();
    let expires_at = Utc::now() + chrono::Duration::days(state.config.session_ttl_days);
    (session_id, token, token_hash, expires_at)
}

fn hash_token(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes()).into()
}

fn session_cookie(state: &AppState, token: String) -> Cookie<'static> {
    Cookie::build((SESSION_COOKIE, token))
        .path("/")
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(state.config.cookie_secure)
        .max_age(CookieDuration::seconds(
            state.config.session_ttl_days.saturating_mul(86_400),
        ))
        .build()
}

fn expired_session_cookie(state: &AppState) -> Cookie<'static> {
    Cookie::build((SESSION_COOKIE, ""))
        .path("/")
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(state.config.cookie_secure)
        .max_age(CookieDuration::ZERO)
        .build()
}

fn normalize_email(raw: &str) -> AppResult<String> {
    let email = raw.trim().to_lowercase();
    let Some((local, domain)) = email.split_once('@') else {
        return Err(AppError::bad_request("Introduce un correo válido"));
    };
    let has_whitespace_or_control = email
        .chars()
        .any(|character| character.is_whitespace() || character.is_control());

    if email.len() > MAX_EMAIL_BYTES
        || has_whitespace_or_control
        || local.is_empty()
        || local.len() > 64
        || domain.is_empty()
        || domain.contains('@')
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
    {
        return Err(AppError::bad_request("Introduce un correo válido"));
    }
    Ok(email)
}

fn normalize_display_name(raw: &str) -> AppResult<String> {
    let name: String = raw.nfc().collect();
    let name = name.trim();
    let characters = name.chars().count();
    if characters == 0 || characters > MAX_DISPLAY_NAME_CHARS || name.chars().any(char::is_control)
    {
        return Err(AppError::bad_request(
            "El nombre debe tener entre 1 y 80 caracteres",
        ));
    }
    Ok(name.to_string())
}

fn validate_password(password: &str) -> AppResult<()> {
    let characters = password.chars().count();
    if !(MIN_PASSWORD_CHARS..=MAX_PASSWORD_CHARS).contains(&characters) {
        return Err(AppError::bad_request(
            "La contraseña debe tener entre 8 y 128 caracteres",
        ));
    }
    Ok(())
}

fn hash_password(password: &str) -> AppResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|error| {
            tracing::error!(%error, "No se pudo calcular el hash de la contraseña");
            AppError::Internal
        })
}

fn verify_password(password: &str, encoded_hash: &str) -> bool {
    let Ok(parsed_hash) = PasswordHash::new(encoded_hash) else {
        tracing::error!("El hash de contraseña guardado no es válido");
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed_hash)
        .is_ok()
}

pub fn origin_is_allowed(origin: Option<&str>, allowed_origins: &[String]) -> bool {
    origin.is_some_and(|origin| {
        allowed_origins
            .iter()
            .any(|allowed| allowed.eq_ignore_ascii_case(origin.trim_end_matches('/')))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emails_are_trimmed_and_lowercased() {
        assert_eq!(
            normalize_email("  Aaron@Example.COM ").unwrap(),
            "aaron@example.com"
        );
        assert!(normalize_email("sin-arroba.example.com").is_err());
        assert!(normalize_email("dos@@example.com").is_err());
        assert!(normalize_email("espacio@example .com").is_err());
    }

    #[test]
    fn passwords_respect_length_limits() {
        assert!(validate_password("corta").is_err());
        assert!(validate_password("una-clave-segura").is_ok());
        assert!(validate_password(&"x".repeat(129)).is_err());
    }

    #[test]
    fn password_hash_round_trips() {
        let hash = hash_password("una-clave-segura").unwrap();
        assert!(verify_password("una-clave-segura", &hash));
        assert!(!verify_password("otra-clave", &hash));
    }

    #[test]
    fn origin_comparison_ignores_external_whitespace_and_case() {
        let allowed = vec!["http://127.0.0.1:5173".to_string()];
        assert!(origin_is_allowed(Some("HTTP://127.0.0.1:5173/"), &allowed));
        assert!(!origin_is_allowed(Some("http://evil.example"), &allowed));
        assert!(!origin_is_allowed(None, &allowed));
    }
}

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;

pub type AppResult<T> = Result<T, AppError>;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("{0}")]
    BadRequest(String),
    #[error("{0}")]
    Unauthenticated(String),
    #[error("{0}")]
    InvalidCredentials(String),
    #[error("Origen no permitido")]
    ForbiddenOrigin,
    #[error("{0}")]
    NotFound(String),
    #[error("Ya existe una cuenta con ese correo")]
    EmailTaken,
    #[error("Ya existe un elemento con ese nombre en esta carpeta")]
    NameConflict,
    #[error("{message}")]
    PayloadTooLarge { code: &'static str, message: String },
    #[error("{0}")]
    InvalidOperation(String),
    #[error("Error interno del servidor")]
    Internal,
}

impl AppError {
    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::BadRequest(message.into())
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::NotFound(message.into())
    }

    pub fn file_too_large(limit_mib: i64) -> Self {
        Self::PayloadTooLarge {
            code: "file_too_large",
            message: format!("El archivo supera el límite de {limit_mib} MiB"),
        }
    }

    pub fn quota_exceeded() -> Self {
        Self::PayloadTooLarge {
            code: "quota_exceeded",
            message: "No queda suficiente espacio en tu cuota".to_string(),
        }
    }
}

#[derive(Serialize)]
struct ErrorEnvelope {
    error: ErrorDetail,
}

#[derive(Serialize)]
struct ErrorDetail {
    code: &'static str,
    message: String,
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code, message) = match self {
            Self::BadRequest(message) => (StatusCode::BAD_REQUEST, "invalid_request", message),
            Self::Unauthenticated(message) => {
                (StatusCode::UNAUTHORIZED, "unauthenticated", message)
            }
            Self::InvalidCredentials(message) => {
                (StatusCode::UNAUTHORIZED, "invalid_credentials", message)
            }
            Self::ForbiddenOrigin => (StatusCode::FORBIDDEN, "forbidden_origin", self.to_string()),
            Self::NotFound(message) => (StatusCode::NOT_FOUND, "not_found", message),
            Self::EmailTaken => (StatusCode::CONFLICT, "email_taken", self.to_string()),
            Self::NameConflict => (StatusCode::CONFLICT, "name_conflict", self.to_string()),
            Self::PayloadTooLarge { code, message } => {
                (StatusCode::PAYLOAD_TOO_LARGE, code, message)
            }
            Self::InvalidOperation(message) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_operation",
                message,
            ),
            Self::Internal => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal_error",
                self.to_string(),
            ),
        };

        (
            status,
            Json(ErrorEnvelope {
                error: ErrorDetail { code, message },
            }),
        )
            .into_response()
    }
}

impl From<sqlx::Error> for AppError {
    fn from(error: sqlx::Error) -> Self {
        tracing::error!(%error, "Error de PostgreSQL");
        Self::Internal
    }
}

impl From<std::io::Error> for AppError {
    fn from(error: std::io::Error) -> Self {
        tracing::error!(%error, "Error de archivos");
        Self::Internal
    }
}

pub fn is_unique_violation(error: &sqlx::Error) -> bool {
    matches!(error, sqlx::Error::Database(database) if database.code().as_deref() == Some("23505"))
}

use std::{env, net::SocketAddr, path::PathBuf};

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct Config {
    pub database_url: String,
    pub bind_addr: SocketAddr,
    pub allowed_origins: Vec<String>,
    pub cookie_secure: bool,
    pub storage_dir: PathBuf,
    pub static_dir: PathBuf,
    pub quota_bytes: i64,
    pub max_upload_bytes: i64,
    pub session_ttl_days: i64,
}

impl Config {
    /// Carga `.env` sin sobrescribir variables que ya existan en el entorno.
    pub fn load_dotenv() {
        let candidates = [
            PathBuf::from(".env"),
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.env"),
        ];
        for path in candidates {
            if path.is_file() && dotenvy::from_path(&path).is_ok() {
                break;
            }
        }
    }

    pub fn from_env() -> Result<Self, String> {
        let database_url = required("DATABASE_URL")?;
        let bind_addr = env_or("BIND_ADDR", "127.0.0.1:8080")
            .parse()
            .map_err(|_| "BIND_ADDR no es una dirección válida".to_string())?;

        let allowed_origins = env_or(
            "ALLOWED_ORIGINS",
            "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:8080,http://localhost:8080",
        )
        .split(',')
        .map(|origin| origin.trim().trim_end_matches('/').to_string())
        .filter(|origin| !origin.is_empty())
        .collect::<Vec<_>>();

        let cookie_secure = env_or("COOKIE_SECURE", "false")
            .parse()
            .map_err(|_| "COOKIE_SECURE debe ser true o false".to_string())?;

        let project_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .ok_or("No se encontró la raíz del proyecto")?
            .to_path_buf();

        Ok(Self {
            database_url,
            bind_addr,
            allowed_origins,
            cookie_secure,
            storage_dir: env_path("STORAGE_DIR").unwrap_or_else(|| project_root.join("storage")),
            static_dir: env_path("STATIC_DIR")
                .unwrap_or_else(|| project_root.join("frontend/dist")),
            quota_bytes: env_i64("QUOTA_BYTES", 5 * 1024 * 1024 * 1024)?,
            max_upload_bytes: env_i64("MAX_UPLOAD_BYTES", 100 * 1024 * 1024)?,
            session_ttl_days: env_i64("SESSION_TTL_DAYS", 7)?,
        })
    }
}

fn required(name: &str) -> Result<String, String> {
    env::var(name).map_err(|_| format!("Falta la variable obligatoria {name} en .env"))
}

fn env_or(name: &str, default: &str) -> String {
    env::var(name).unwrap_or_else(|_| default.to_string())
}

fn env_path(name: &str) -> Option<PathBuf> {
    env::var(name)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
}

fn env_i64(name: &str, default: i64) -> Result<i64, String> {
    match env::var(name) {
        Ok(value) => {
            let parsed: i64 = value
                .parse()
                .map_err(|_| format!("{name} debe ser un número entero"))?;
            if parsed <= 0 {
                return Err(format!("{name} debe ser mayor que cero"));
            }
            Ok(parsed)
        }
        Err(_) => Ok(default),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_required_variable_is_a_clear_error() {
        let result = required("ACNUBE_VARIABLE_QUE_NO_EXISTE");
        assert!(
            result
                .unwrap_err()
                .contains("ACNUBE_VARIABLE_QUE_NO_EXISTE")
        );
    }
}

use acnube_backend::{AppState, build_router, config::Config};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "acnube_backend=info,tower_http=info".into()),
        )
        .init();

    Config::load_dotenv();
    let config = match Config::from_env() {
        Ok(config) => config,
        Err(message) => {
            eprintln!("Error de configuración: {message}");
            std::process::exit(1);
        }
    };
    let bind_addr = config.bind_addr;
    let state = AppState::connect(config).await?;
    let app = build_router(state);

    let listener = tokio::net::TcpListener::bind(bind_addr).await?;
    tracing::info!("ACNube escuchando en http://{bind_addr}");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

async fn shutdown_signal() {
    if let Err(error) = tokio::signal::ctrl_c().await {
        tracing::error!(%error, "No se pudo escuchar la señal de cierre");
    } else {
        tracing::info!("Cerrando ACNube…");
    }
}

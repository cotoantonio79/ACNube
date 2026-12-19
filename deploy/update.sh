#!/usr/bin/env bash
# Descarga la última imagen publicada en GitHub Container Registry y recrea la
# aplicación solo si la imagen cambió. Lo ejecuta el temporizador del sistema.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT_DIR/.env"
COMPOSE_FILE="$ROOT_DIR/deploy/docker-compose.yml"

if [[ ! -f "$ENV_FILE" ]]; then
    echo "Falta $ENV_FILE. Cópialo de deploy/.env.example y completa los valores." >&2
    exit 1
fi

echo "[$(date -Is)] Buscando una imagen nueva de ACNube…"
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" pull app
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d --remove-orphans
echo "[$(date -Is)] ACNube está actualizado y en marcha."


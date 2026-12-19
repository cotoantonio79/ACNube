#!/usr/bin/env bash
# Instalación inicial en un VPS Linux con Docker Engine y el plugin Compose.
# Activa el temporizador que busca nuevas imágenes cada cinco minutos.
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
    echo "Ejecútalo como root: sudo bash deploy/install-vps.sh" >&2
    exit 1
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNITS_DIR="$APP_DIR/deploy/systemd"

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
    echo "Falta Docker Engine con el plugin 'docker compose'." >&2
    echo "Instálalo primero y vuelve a ejecutar este script." >&2
    exit 1
fi

if [[ ! -f "$APP_DIR/.env" ]]; then
    echo "Falta $APP_DIR/.env." >&2
    echo "Copia el ejemplo y completa dominio, imagen y contraseña:" >&2
    echo "  cp $APP_DIR/deploy/.env.example $APP_DIR/.env" >&2
    exit 1
fi

for unit in acnube-update.service acnube-update.timer; do
    sed "s|__APP_DIR__|$APP_DIR|g" "$UNITS_DIR/$unit" > "/etc/systemd/system/$unit"
done

systemctl daemon-reload
systemctl enable --now acnube-update.timer

echo "Temporizador activado. Arrancando ACNube por primera vez…"
bash "$APP_DIR/deploy/update.sh"

echo ""
echo "Instalación completada. Estado del temporizador:"
systemctl list-timers --all acnube-update.timer --no-pager


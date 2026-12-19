# Despliegue de ACNube en un VPS con actualización automática

Este documento explica cómo pasar el código a GitHub, publicar una imagen de ACNube y mantener un VPS actualizado automáticamente cada vez que se sube una versión nueva a `main`.

- Repositorio: <https://github.com/cotoantonio79/ACNube>
- Ejecuciones de GitHub Actions: <https://github.com/cotoantonio79/ACNube/actions>
- Imagen pública: <https://github.com/cotoantonio79/ACNube/pkgs/container/acnube>

## Cómo funciona

```text
git push a main (o etiqueta v*)
        │
        ▼
GitHub Actions: pruebas Rust + pruebas y build de SolidJS
        │  solo si todo pasa
        ▼
Imagen Docker para x86_64 en GitHub Container Registry (GHCR)
        │
        ▼  cada 5 minutos
Temporizador systemd en el VPS → docker compose pull app
        │
        ▼  si cambió la imagen
Se recrea solo el contenedor de ACNube; PostgreSQL y los archivos no se tocan
        │
        ▼
Caddy sirve HTTPS en tu dominio
```

La imagen se publica para `linux/amd64` (VPS x86_64). PostgreSQL, los archivos y los certificados viven en volúmenes Docker persistentes.

## Archivos implicados

| Archivo | Función |
|---|---|
| [Dockerfile](../Dockerfile) | Compila SolidJS con Bun y Rust en varias etapas; la imagen final no lleva toolchains |
| [docker-compose.yml](../deploy/docker-compose.yml) | Servicios `app`, `db` (PostgreSQL 17) y `caddy` (HTTPS) |
| [Caddyfile](../deploy/Caddyfile) | Proxy inverso y certificado automático para el dominio |
| [deploy/.env.example](../deploy/.env.example) | Plantilla de configuración del VPS |
| [update.sh](../deploy/update.sh) | Descarga la última imagen y recrea la aplicación si cambió |
| [install-vps.sh](../deploy/install-vps.sh) | Instala el temporizador systemd y hace el primer arranque |
| [acnube-update.timer](../deploy/systemd/acnube-update.timer) | Ejecuta la búsqueda de actualizaciones cada 5 minutos |
| [ci-publish.yml](../.github/workflows/ci-publish.yml) | Pruebas, build y publicación en GHCR desde GitHub Actions |

## 1. Subir el repositorio a GitHub

El repositorio se publica en GitHub y la rama principal debe llamarse `main`. El workflow [ci-publish.yml](../.github/workflows/ci-publish.yml) se activa con:

- `push` a `main`: ejecuta todas las pruebas y publica la imagen `latest`, la de la rama y la del commit.
- `push` de una etiqueta `v*`, por ejemplo `v1.2.0`: también publica la imagen con ese número de versión.
- `pull_request`: ejecuta las pruebas, sin publicar imagen.
- `workflow_dispatch`: permite lanzarlo a mano desde la pestaña **Actions**.

La publicación solo ocurre si pasan las pruebas del backend y del frontend.

### Acceso del VPS a la imagen

La imagen se publica en `ghcr.io/cotoantonio79/acnube` (los nombres de imagen siempre van en minúsculas) y el paquete es público, así que el VPS puede descargarla sin iniciar sesión. Puedes verlo en <https://github.com/cotoantonio79/ACNube/pkgs/container/acnube>.

Si en el futuro cambias la visibilidad del paquete a privada, crea un token clásico de GitHub con el permiso `read:packages` y úsalo en el VPS así:

```bash
sudo docker login ghcr.io -u cotoantonio79
# Cuando pida la contraseña, pega el token; no es la contraseña de tu cuenta.
```

Las credenciales quedan en `/root/.docker/config.json` y el temporizador, que se ejecuta como root, puede usarlas. No guardes el token en `.env` ni en Git.

El nombre de la imagen es la ruta completa del repositorio en minúsculas: `cotoantonio79/ACNube` se convierte en `ghcr.io/cotoantonio79/acnube`. El workflow publica ahí las etiquetas `latest`, `main`, la del commit y la de cada etiqueta `v*`.

## 2. Preparar el VPS

Requisitos:

- VPS Linux x86_64 (`amd64`) con Docker Engine y el plugin `docker compose`. Instalación oficial: <https://docs.docker.com/engine/install/>.
- Acceso `sudo` o root.
- Un dominio (por ejemplo `drive.tudominio.com`) con registro A o AAAA apuntando a la IP del VPS.
- Puertos TCP `80` y `443`, y UDP `443`, abiertos en el firewall del proveedor y del sistema.
- Puerto `22` para administrar el servidor. No hace falta abrir el 8080 ni el 5432.

### Clonar e instalar

```bash
sudo git clone https://github.com/cotoantonio79/ACNube.git /opt/acnube
cd /opt/acnube
```

Si el repositorio es privado, clónalo con el método de autenticación que ya uses (clave SSH de despliegue o Git con credenciales). No guardes tokens dentro de la URL del remoto.

En el VPS, el archivo `.env` de la raíz es el de **despliegue**, no el `.env` de desarrollo local. Créalo desde la plantilla:

```bash
cp deploy/.env.example .env
nano .env
```

Completa estos valores:

```dotenv
ACNUBE_IMAGE=ghcr.io/cotoantonio79/acnube:latest
ACNUBE_DOMAIN=drive.tudominio.com
ALLOWED_ORIGINS=https://drive.tudominio.com
POSTGRES_PASSWORD=una-cadena-larga-solo-con-letras-y-numeros
```

Para generar una contraseña segura y compatible con la URL de conexión:

```bash
openssl rand -hex 24
```

`ACNUBE_DOMAIN` debe coincidir con el dominio que apunta al VPS y `ALLOWED_ORIGINS` con la URL HTTPS que abrirás en el navegador. Usa minúsculas para `ACNUBE_IMAGE`.

Instala el temporizador y arranca ACNube por primera vez:

```bash
sudo bash deploy/install-vps.sh
```

El script:

1. Comprueba que Docker Compose y `.env` existan.
2. Instala y activa `acnube-update.timer`.
3. Ejecuta `deploy/update.sh`: descarga la imagen, levanta PostgreSQL, la aplicación y Caddy.

Caddy obtiene el certificado HTTPS automáticamente cuando el dominio ya apunta al VPS. La primera descarga de la imagen y el primer arranque pueden tardar unos segundos.

## 3. Comprobar el despliegue

```bash
cd /opt/acnube

# Servicios y estado de salud
sudo docker compose --env-file .env -f deploy/docker-compose.yml ps

# Registro del temporizador y de la última actualización
sudo systemctl status acnube-update.timer --no-pager
sudo journalctl -u acnube-update.service -n 80 --no-pager

# Logs de la aplicación
sudo docker compose --env-file .env -f deploy/docker-compose.yml logs -f app
```

Después abre `https://TU_DOMINIO`. Debería aparecer la pantalla de inicio de sesión de ACNube; crea la primera cuenta desde **Crea tu espacio**.

## 4. Publicar nuevas versiones

El flujo normal es:

```bash
git add .
git commit -m "Describe el cambio"
git push origin main
```

1. GitHub Actions ejecuta las pruebas.
2. Si pasan, publica una imagen nueva con las etiquetas `latest`, `main` y el SHA del commit.
3. En un máximo de unos cinco minutos, el temporizador del VPS descarga la imagen, detecta que cambió y recrea el contenedor `app`.
4. Los datos de PostgreSQL y los archivos de `storage` permanecen en sus volúmenes.

Para lanzar la actualización sin esperar al temporizador:

```bash
sudo systemctl start acnube-update.service
sudo journalctl -u acnube-update.service -n 40 --no-pager
```

### Etiquetas de versión

Para marcar una versión concreta:

```bash
git tag v1.2.0
git push origin v1.2.0
```

El workflow publica `latest`, el SHA del commit y `v1.2.0` (también para la etiqueta `main` cuando el push es a la rama). El VPS sigue usando `latest`, así que recibirá la versión nueva en la siguiente pasada del temporizador.

### Volver a una versión anterior

Las imágenes antiguas conservan su etiqueta SHA y su etiqueta de versión. Para fijar el VPS a una de ellas, edita `.env` y cambia solo `ACNUBE_IMAGE`:

```dotenv
ACNUBE_IMAGE=ghcr.io/cotoantonio79/acnube:v1.2.0
# o usa el SHA del commit: ghcr.io/cotoantonio79/acnube:0123456789abcdef...
```

Después:

```bash
sudo bash deploy/update.sh
```

Mientras la imagen esté fijada a una versión concreta, el temporizador no cambia nada. Para volver a recibir actualizaciones automáticas, devuelve `ACNUBE_IMAGE` a `:latest` y ejecuta otra vez `deploy/update.sh`.

## 5. Copias de seguridad

Los datos importantes están en dos volúmenes:

- `acnube_pgdata`: base de datos PostgreSQL.
- `acnube_acnube_storage`: archivos subidos por los usuarios.

Ejemplo de copia manual desde `/opt/acnube`:

```bash
sudo docker compose --env-file .env -f deploy/docker-compose.yml exec -T db \
  pg_dump -U acnube acnube > backup.sql

sudo docker run --rm \
  -v acnube_acnube_storage:/data \
  -v "$PWD":/backup \
  alpine tar czf /backup/storage.tgz -C /data .
```

Guarda ambos archivos fuera del VPS. Para una copia totalmente coherente entre base y archivos, detén `app` brevemente antes de hacerla o programa una ventana de mantenimiento. Nunca uses `docker compose down -v` en producción: elimina los volúmenes.

## Seguridad

- No subas `.env`, tokens de GHCR ni claves privadas al repositorio. `.env` ya está ignorado por Git.
- Expón solo `80`, `443` y el puerto de administración SSH. PostgreSQL y la aplicación no publican puertos al exterior en el compose.
- Usa un token de GHCR con el permiso mínimo (`read:packages`) si el paquete es privado.
- Activa la protección de la rama `main` en GitHub si quieres que todo cambio pase por pull request y las pruebas obligatorias antes de publicar.
- Mantén el sistema actualizado y revisa los logs del temporizador después de cada cambio importante.

## Problemas frecuentes en el VPS

| Síntoma | Qué revisar |
|---|---|
| `unauthorized` o `denied` al descargar la imagen | Inicia sesión en GHCR con un token `read:packages` o haz público el paquete |
| Caddy no obtiene certificado | DNS del dominio, puertos 80/443 abiertos y que `ACNUBE_DOMAIN` no incluya `https://` |
| El navegador rechaza las peticiones de escritura (`forbidden_origin`) | `ALLOWED_ORIGINS` debe ser exactamente el origen HTTPS con el que abres la web |
| El contenedor `app` no pasa el healthcheck | `journalctl -u acnube-update.service` y los logs de `app`; confirma la imagen y la contraseña de PostgreSQL |
| Quieres actualizar ya | `sudo systemctl start acnube-update.service` |
| Quieres desactivar las actualizaciones automáticas | `sudo systemctl disable --now acnube-update.timer` |

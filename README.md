# ACNube

Repositorio: [github.com/cotoantonio79/ACNube](https://github.com/cotoantonio79/ACNube)

**Tu nube personal, ordenada y privada.** ACNube es un drive privado con cuentas de usuario, carpetas, subida y descarga de archivos y control de cuota. El backend está escrito en Rust, la interfaz en SolidJS y los archivos se guardan dentro de este mismo proyecto.

![Unidad de ACNube con archivos y carpeta](docs/screenshots/04-archivos-subidos.png)

## Funciones

- Registro, inicio y cierre de sesión con contraseña.
- Cada usuario tiene su propia unidad `Mi ACNube`; nadie más puede ver ni modificar sus elementos.
- Carpetas anidadas, navegación con migas de pan y creación de carpetas.
- Subida de varios archivos con progreso, cola secuencial y errores por archivo.
- Subida arrastrando y soltando archivos sobre la carpeta actual.
- Descarga, renombrado, movimiento y eliminación con confirmación.
- Cuota de 5 GiB por usuario, visible en la barra lateral.
- Interfaz adaptable a móvil, en español y navegable con teclado.

La primera versión no incluye elementos compartidos, enlaces públicos, papelera recuperable, historial de versiones, búsqueda por contenido ni recuperación de contraseña por correo.

## Tecnologías

| Parte | Herramientas |
|---|---|
| Backend | Rust 2024, Axum 0.8, Tokio, SQLx 0.8 |
| Base de datos | PostgreSQL 19 (requiere PostgreSQL 15 o superior) |
| Frontend | SolidJS 1.9, Solid Router, TypeScript estricto, Vite 7 |
| Herramientas del frontend | Bun 1.4 (dependencias, scripts y pruebas unitarias) |
| Pruebas de navegador | Playwright Core con Edge o Chrome, ejecutado con Bun |
| Despliegue | Docker (linux/amd64), Docker Compose, Caddy (HTTPS), systemd, GitHub Actions y GHCR |

### Por qué Bun y Vite

Bun instala las dependencias, ejecuta los scripts y corre las pruebas unitarias. Vite se mantiene como servidor de desarrollo y empaquetador de SolidJS porque es su integración estándar y aporta recarga en caliente. El resultado se sirve desde el propio backend en producción.

## Estructura

```text
ACNube/
├─ backend/                  # API Rust
│  ├─ migrations/            # Esquema SQL versionado
│  ├─ src/
│  │  ├─ auth.rs             # Contraseñas, sesiones y usuario autenticado
│  │  ├─ drive.rs            # Carpetas, archivos, cuota y descargas
│  │  ├─ storage.rs          # Blobs y limpieza de archivos huérfanos
│  │  ├─ config.rs           # Variables de entorno
│  │  ├─ error.rs            # Errores JSON uniformes
│  │  ├─ extract.rs          # Extractor JSON con errores de la API
│  │  └─ lib.rs / main.rs    # Router, arranque y servidor estático
│  └─ tests/api.rs           # Pruebas de integración HTTP
├─ frontend/
│  ├─ src/
│  │  ├─ api.ts              # Cliente tipado de la API
│  │  ├─ auth.tsx            # Sesión compartida de SolidJS
│  │  ├─ pages/              # Login, registro y unidad
│  │  ├─ components/         # Diálogos, filas, iconos y cola de subidas
│  │  ├─ format.ts           # Formatos de tamaño, fecha e iniciales
│  │  └─ folder-options.ts   # Destinos válidos del diálogo Mover
│  ├─ tests/                 # Pruebas unitarias y E2E
│  ├─ package.json
│  └─ bun.lock
├─ storage/
│  ├─ blobs/                 # Archivos subidos (UUID, sin nombre original)
│  └─ .tmp/                  # Subidas en curso
├─ scripts/
│  ├─ setup-db.ps1           # Crea rol y bases; escribe .env
│  └─ run-test-backend.ps1   # Backend aislado para las pruebas E2E
├─ deploy/
│  ├─ docker-compose.yml     # Aplicación + PostgreSQL + Caddy para el VPS
│  ├─ Caddyfile              # HTTPS automático con el dominio propio
│  ├─ .env.example           # Variables de despliegue
│  ├─ update.sh              # Descarga la última imagen desde GHCR
│  ├─ install-vps.sh         # Instala el temporizador systemd
│  └─ systemd/               # Servicio y temporizador de actualización
├─ .github/workflows/
│  └─ ci-publish.yml         # Pruebas, build y publicación de la imagen
├─ Dockerfile                # Imagen multi-etapa de ACNube
├─ docs/screenshots/
├─ docs/DESPLIEGUE.md        # Guía paso a paso para GitHub y el VPS
├─ .env.example
└─ README.md
```

## Puesta en marcha

### 1. Requisitos

- Rust estable con soporte para edición 2024.
- Bun 1.4 o superior (`bun --version`).
- PostgreSQL 15 o superior iniciado en `127.0.0.1:5432`.
- Un rol administrador de PostgreSQL con permisos para crear roles y bases.

El proyecto se probó con Rust 1.100.1, Bun 1.4.5 y PostgreSQL 19 en Windows.

### 2. Crear la base de datos

Desde la raíz del proyecto:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-db.ps1
```

El script pide la contraseña del usuario `postgres` (u otro con `-AdminUser`), crea el rol de aplicación `acnube_app`, las bases `acnube` y `acnube_test`, comprueba el acceso y escribe la configuración local en `.env`.

- La contraseña de la aplicación se genera aleatoriamente y no se muestra por pantalla.
- La contraseña del administrador solo se usa durante la provisión; no se guarda.
- `.env` está ignorado por Git. Nunca se debe subir al repositorio.
- Volver a ejecutar el script renueva la contraseña de `acnube_app` y actualiza las dos URLs de `.env`; conserva el resto de variables.

Si el administrador se llama distinto de `postgres`, indícalo con `-AdminUser nombre`. Para automatización existe `-UsePgPasswordEnv`, que toma la contraseña de administrador desde la variable de entorno `PGPASSWORD`.

### 3. Ejecutar en desarrollo

En una terminal, desde la raíz:

```powershell
cargo run --manifest-path backend/Cargo.toml
```

El backend aplica las migraciones automáticamente y escucha en `http://127.0.0.1:8080`.

En otra terminal:

```powershell
cd frontend
bun install --frozen-lockfile
bun run dev
```

Abre **http://127.0.0.1:5173**. Vite sirve la interfaz y reenvía `/api` al backend; al compartir origen, la cookie de sesión funciona sin configurar CORS.

### 4. Ejecutar como aplicación local en un solo puerto

```powershell
cd frontend
bun install --frozen-lockfile
bun run build
cd ..
cargo run --manifest-path backend/Cargo.toml
```

Abre **http://127.0.0.1:8080**. El backend sirve la API y el contenido de `frontend/dist`; las rutas de SolidJS reciben `index.html` como respaldo.

Para una compilación optimizada:

```powershell
cargo build --release --manifest-path backend/Cargo.toml
.\backend\target\release\acnube-backend.exe
```

Ejecuta el backend desde la raíz o desde `backend/`: la configuración busca `.env` en el directorio actual y en la raíz del proyecto. `STORAGE_DIR` y `STATIC_DIR` permiten cambiar las rutas por defecto.

## Configuración

`.env.example` documenta todas las variables. Las importantes:

| Variable | Uso | Valor por defecto |
|---|---|---|
| `DATABASE_URL` | Conexión de la aplicación a PostgreSQL | Obligatoria |
| `TEST_DATABASE_URL` | Base para `cargo test` y E2E | Obligatoria para pruebas |
| `BIND_ADDR` | Dirección donde escucha Axum | `127.0.0.1:8080` |
| `ALLOWED_ORIGINS` | Orígenes permitidos para peticiones que cambian estado | Orígenes locales 5173 y 8080 |
| `COOKIE_SECURE` | Marca `Secure` en la cookie (activar tras HTTPS) | `false` |
| `STORAGE_DIR` | Carpeta de blobs y temporales | `ACNube/storage` |
| `STATIC_DIR` | Build estático del frontend | `ACNube/frontend/dist` |
| `QUOTA_BYTES` | Cuota inicial de cada cuenta nueva | 5 GiB |
| `MAX_UPLOAD_BYTES` | Tamaño máximo por archivo | 100 MiB |
| `SESSION_TTL_DAYS` | Duración de una sesión | 7 días |

## API

Todas las rutas empiezan por `/api`. Los errores tienen la forma `{"error":{"code":"…","message":"…"}}`.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/health` | Comprueba servidor y base de datos |
| `POST` | `/api/auth/register` | Crea cuenta, carpeta raíz y sesión |
| `POST` | `/api/auth/login` | Inicia sesión |
| `POST` | `/api/auth/logout` | Revoca la sesión y borra la cookie |
| `GET` | `/api/auth/me` | Usuario y cuota actuales |
| `GET` | `/api/drive?folder_id=…` | Contenido, migas y cuota; sin ID devuelve la raíz |
| `GET` | `/api/folders` | Todas las carpetas del usuario |
| `POST` | `/api/folders` | Crea una carpeta (`name`, `parent_id` opcional) |
| `POST` | `/api/files?folder_id=…` | Sube un archivo en el campo multipart `file` |
| `GET` | `/api/files/{id}/download` | Descarga el archivo original |
| `PATCH` | `/api/items/{id}` | Cambia `name` y/o `parent_id` |
| `DELETE` | `/api/items/{id}` | Elimina un archivo o una carpeta con su contenido |

Las peticiones `POST`, `PATCH` y `DELETE` deben incluir un encabezado `Origin` permitido. El navegador lo envía automáticamente.

## Datos, cuota y seguridad

- **PostgreSQL guarda** usuarios, sesiones y metadatos de archivos y carpetas. Los binarios viven en `storage/blobs/<uuid>` y nunca se nombran con el nombre enviado por el usuario.
- **Una sola tabla de elementos** (`drive_items`) representa archivos y carpetas. Un índice único por propietario, carpeta y nombre sin distinguir mayúsculas evita duplicados; la raíz no se puede renombrar, mover ni eliminar.
- **La cuota se actualiza en la misma transacción** que los metadatos. Las subidas y borrados bloquean la fila del usuario para que dos operaciones concurrentes no superen el límite.
- **Los blobs se confirman antes que la base de datos.** Si una operación falla, se borra el archivo físico; si el proceso se interrumpe, la limpieza de arranque elimina restos y blobs sin referencia con más de una hora de antigüedad.
- **Contraseñas:** Argon2id con sal aleatoria. **Sesiones:** token aleatorio de 256 bits; en la base solo se guarda su hash SHA-256. La cookie es `HttpOnly`, `SameSite=Lax`, `Path=/` y `Secure` si `COOKIE_SECURE=true`.
- **Aislamiento:** cada consulta de lectura o escritura comprueba el propietario. Un recurso de otro usuario responde `404`, sin confirmar que exista.
- **Subidas:** se escriben en streaming, se cuenta el tamaño real y se aplican los límites de archivo y cuota. Las descargas se envían como `attachment`, con nombre UTF-8 y `X-Content-Type-Options: nosniff`.
- **Nombres:** se normalizan a NFC, se recortan y rechazan separadores, caracteres de control, nombres vacíos o terminados en punto. El servidor impone cabeceras CSP, `X-Frame-Options` y `Referrer-Policy`.

## Cómo se organiza el código

- El backend agrupa el código por responsabilidad, no por capas ceremoniales. Los manejadores validan la entrada y delegan en funciones concretas; los errores se convierten a HTTP en un único lugar (`error.rs`).
- En el frontend cada componente tiene una tarea visible. `Drive.tsx` coordina la vista y sus acciones, `api.ts` concentra las llamadas HTTP y los componentes de diálogo reciben una operación `onSubmit` ya preparada.
- Las reglas con lógica propia están aisladas y probadas con Bun: `format.ts` y `folder-options.ts`.
- Los identificadores y nombres de código están en inglés; la interfaz, los mensajes de error y esta documentación están en español.

## Pruebas

Las pruebas de integración usan exclusivamente `acnube_test` y vacían sus tablas entre escenarios.

```powershell
# Backend: unitarias + integración HTTP
cargo test --manifest-path backend/Cargo.toml
cargo fmt --manifest-path backend/Cargo.toml -- --check
cargo clippy --manifest-path backend/Cargo.toml --all-targets -- -D warnings

# Frontend: unitarias con Bun y comprobación de tipos/build
cd frontend
bun test
bun run build
```

### Prueba E2E con navegador real

La prueba E2E usa Edge o Chrome en modo headless mediante Playwright Core. Crea una cuenta de prueba, sube archivos, arrastra uno, renombra, mueve, descarga, elimina, cierra sesión, vuelve a entrar y comprueba el menú móvil.

1. Compila el frontend y el backend en modo debug:

   ```powershell
   cd frontend
   bun run build
   cd ..
   cargo build --manifest-path backend/Cargo.toml
   ```

2. En otra terminal, arranca el backend aislado con la base de pruebas:

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-test-backend.ps1
   ```

3. Desde `frontend/`:

   ```powershell
   $env:ACNUBE_E2E_URL = "http://127.0.0.1:8081"
   bun run test:e2e
   ```

La prueba detecta Edge o Chrome en sus rutas habituales. Si el navegador está en otra ubicación, define `ACNUBE_BROWSER_PATH`. Para guardar capturas, define `ACNUBE_SCREENSHOT_DIR`; las capturas de este README se generaron así. No apuntes la prueba E2E a la base principal si no quieres dejar una cuenta de prueba en ella.

## Despliegue en VPS con actualizaciones desde GitHub

El repositorio incluye todo lo necesario para publicar ACNube en un VPS y actualizarlo automáticamente desde GitHub:

```text
push a main o etiqueta v* → pruebas en GitHub Actions → imagen en GHCR
→ el VPS la descarga cada 5 minutos → recrea solo la aplicación → HTTPS con Caddy
```

- La imagen Docker se construye en varias etapas con Bun y Rust y se publica para `linux/amd64` (VPS x86_64).
- El paquete es público en GHCR (`ghcr.io/cotoantonio79/acnube:latest`), así que el VPS no necesita credenciales para descargarlo.
- El VPS guarda PostgreSQL, los archivos y los certificados en volúmenes persistentes; una actualización no borra datos.
- El temporizador `acnube-update.timer` busca la última imagen cada cinco minutos; no hace falta entrar por SSH en cada publicación.
- Se puede fijar una versión concreta o volver a una anterior cambiando `ACNUBE_IMAGE` en el `.env` del VPS.

La guía completa, con requisitos del dominio, acceso a GHCR, instalación, comprobaciones, rollback y copias de seguridad, está en [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

## Problemas frecuentes

- **La ejecución de scripts está deshabilitada:** usa `powershell.exe -NoProfile -ExecutionPolicy Bypass -File …` como se muestra arriba. Solo afecta a esa ejecución.
- **`Falta la variable obligatoria DATABASE_URL`:** aún no se ejecutó la provisión o no existe `.env` en la raíz.
- **Error de conexión a PostgreSQL:** comprueba el servicio local y que `acnube_app` pueda entrar con la contraseña de `.env`. Puedes repetir la provisión; renovará la contraseña.
- **Puerto ocupado:** cambia `BIND_ADDR` en `.env` o detén el proceso que usa el puerto. En desarrollo, Vite usa el puerto 5173.
- **La interfaz no aparece en 8080:** ejecuta `bun run build` dentro de `frontend/` para generar `frontend/dist`.

## Estado de esta entrega

Incluye un MVP funcional y verificado de drive personal. Quedan fuera de alcance, por ahora, compartir archivos, papelera, versiones, búsqueda avanzada, recuperación de contraseña y despliegue multiusuario en red. El almacenamiento local y la sesión en PostgreSQL están preparados para evolucionar a esas funciones.

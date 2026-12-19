use std::{path::PathBuf, sync::LazyLock};

use acnube_backend::{AppState, build_router, config::Config};
use axum::{
    Router,
    body::Body,
    http::{HeaderMap, Method, Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::sync::{Mutex, MutexGuard};
use tower::ServiceExt;
use uuid::Uuid;

const ORIGIN: &str = "http://127.0.0.1:5173";
const TEST_QUOTA: i64 = 700 * 1024;
const TEST_MAX_UPLOAD: i64 = 512 * 1024;

// Las pruebas comparten una base y se ejecutan de una en una.
static TEST_LOCK: LazyLock<Mutex<()>> = LazyLock::new(|| Mutex::new(()));

struct TestApp {
    router: Router,
    storage_root: PathBuf,
    _temp: TempDir,
    _guard: MutexGuard<'static, ()>,
}

struct TestResponse {
    status: StatusCode,
    headers: HeaderMap,
    body: Vec<u8>,
}

impl TestResponse {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_else(|error| {
            panic!(
                "La respuesta no es JSON ({error}): {}",
                String::from_utf8_lossy(&self.body)
            )
        })
    }

    fn cookie(&self, name: &str) -> Option<String> {
        self.headers
            .get_all("set-cookie")
            .iter()
            .filter_map(|value| value.to_str().ok())
            .filter_map(|value| value.split(';').next())
            .find(|pair| pair.starts_with(&format!("{name}=")))
            .map(str::to_string)
    }
}

async fn test_app() -> TestApp {
    let guard = TEST_LOCK.lock().await;
    Config::load_dotenv();
    let database_url = std::env::var("TEST_DATABASE_URL").expect(
        "Falta TEST_DATABASE_URL. Ejecuta scripts/setup-db.ps1 y vuelve a lanzar las pruebas.",
    );
    let temp = tempfile::tempdir().unwrap();
    let storage_root = temp.path().join("storage");
    let config = Config {
        database_url,
        bind_addr: "127.0.0.1:0".parse().unwrap(),
        allowed_origins: vec![ORIGIN.to_string()],
        cookie_secure: false,
        storage_dir: storage_root.clone(),
        static_dir: temp.path().join("dist"),
        quota_bytes: TEST_QUOTA,
        max_upload_bytes: TEST_MAX_UPLOAD,
        session_ttl_days: 7,
    };
    let state = AppState::connect(config).await.expect(
        "No se pudo conectar a TEST_DATABASE_URL. Comprueba que PostgreSQL esté iniciado y que la base de pruebas exista.",
    );
    sqlx::query("TRUNCATE TABLE users CASCADE")
        .execute(&state.pool)
        .await
        .unwrap();
    let router = build_router(state);
    TestApp {
        router,
        storage_root,
        _temp: temp,
        _guard: guard,
    }
}

impl TestApp {
    async fn send(&self, request: Request<Body>) -> TestResponse {
        let response = self.router.clone().oneshot(request).await.unwrap();
        let (parts, body) = response.into_parts();
        let bytes = body.collect().await.unwrap().to_bytes();
        TestResponse {
            status: parts.status,
            headers: parts.headers,
            body: bytes.to_vec(),
        }
    }

    async fn get(&self, uri: &str, cookie: Option<&str>) -> TestResponse {
        let mut builder = Request::builder().method(Method::GET).uri(uri);
        if let Some(cookie) = cookie {
            builder = builder.header("cookie", cookie);
        }
        self.send(builder.body(Body::empty()).unwrap()).await
    }

    async fn json(
        &self,
        method: Method,
        uri: &str,
        cookie: Option<&str>,
        body: Value,
    ) -> TestResponse {
        self.send(json_request(method, uri, cookie, Some(ORIGIN), Some(body)))
            .await
    }

    async fn register(&self, email: &str, name: &str) -> (String, Value) {
        let response = self
            .json(
                Method::POST,
                "/api/auth/register",
                None,
                json!({
                    "email": email,
                    "display_name": name,
                    "password": "una-clave-segura",
                }),
            )
            .await;
        assert_eq!(response.status, StatusCode::CREATED, "{}", response.json());
        let cookie = response.cookie("acnube_session").unwrap();
        (cookie, response.json()["user"].clone())
    }

    async fn create_folder(&self, cookie: &str, parent_id: Option<Uuid>, name: &str) -> Value {
        let mut body = json!({ "name": name });
        if let Some(parent_id) = parent_id {
            body["parent_id"] = json!(parent_id);
        }
        let response = self
            .json(Method::POST, "/api/folders", Some(cookie), body)
            .await;
        assert_eq!(response.status, StatusCode::CREATED, "{}", response.json());
        response.json()["item"].clone()
    }

    async fn upload(
        &self,
        cookie: &str,
        folder_id: Option<Uuid>,
        filename: &str,
        contents: &[u8],
    ) -> TestResponse {
        let request = upload_request(cookie, folder_id, filename, contents);
        self.send(request).await
    }

    fn blob_count(&self) -> usize {
        std::fs::read_dir(self.storage_root.join("blobs"))
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| entry.path().is_file() && entry.file_name() != ".gitkeep")
            .count()
    }
}

fn json_request(
    method: Method,
    uri: &str,
    cookie: Option<&str>,
    origin: Option<&str>,
    body: Option<Value>,
) -> Request<Body> {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(cookie) = cookie {
        builder = builder.header("cookie", cookie);
    }
    if let Some(origin) = origin {
        builder = builder.header("origin", origin);
    }
    let body = match body {
        Some(value) => {
            builder = builder.header("content-type", "application/json");
            Body::from(value.to_string())
        }
        None => Body::empty(),
    };
    builder.body(body).unwrap()
}

fn upload_request(
    cookie: &str,
    folder_id: Option<Uuid>,
    filename: &str,
    contents: &[u8],
) -> Request<Body> {
    const BOUNDARY: &str = "----acnube-test-boundary";
    let uri = match folder_id {
        Some(folder_id) => format!("/api/files?folder_id={folder_id}"),
        None => "/api/files".to_string(),
    };

    let mut body = Vec::new();
    body.extend_from_slice(
        format!(
            "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\nContent-Type: application/octet-stream\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(contents);
    body.extend_from_slice(format!("\r\n--{BOUNDARY}--\r\n").as_bytes());

    Request::builder()
        .method(Method::POST)
        .uri(uri)
        .header("origin", ORIGIN)
        .header("cookie", cookie)
        .header(
            "content-type",
            format!("multipart/form-data; boundary={BOUNDARY}"),
        )
        .body(Body::from(body))
        .unwrap()
}

#[tokio::test]
async fn registration_login_and_sessions() {
    let app = test_app().await;

    let blocked = app
        .send(json_request(
            Method::POST,
            "/api/auth/register",
            None,
            Some("http://sitio-no-autorizado.example"),
            Some(json!({
                "email": "intruso@example.com",
                "display_name": "Intruso",
                "password": "una-clave-segura",
            })),
        ))
        .await;
    assert_eq!(blocked.status, StatusCode::FORBIDDEN);
    assert_eq!(blocked.json()["error"]["code"], "forbidden_origin");

    let response = app
        .json(
            Method::POST,
            "/api/auth/register",
            None,
            json!({
                "email": "  Ana@Example.COM ",
                "display_name": "Ana",
                "password": "una-clave-segura",
            }),
        )
        .await;
    assert_eq!(response.status, StatusCode::CREATED, "{}", response.json());
    let cookie = response.cookie("acnube_session").unwrap();
    let user = &response.json()["user"];
    assert_eq!(user["email"], "ana@example.com");
    assert_eq!(user["display_name"], "Ana");
    assert_eq!(user["used_bytes"], 0);
    assert_eq!(user["quota_bytes"], TEST_QUOTA);

    let me = app.get("/api/auth/me", Some(&cookie)).await;
    assert_eq!(me.status, StatusCode::OK);
    assert_eq!(me.json()["user"]["email"], "ana@example.com");

    let anonymous = app.get("/api/auth/me", None).await;
    assert_eq!(anonymous.status, StatusCode::UNAUTHORIZED);
    assert_eq!(anonymous.json()["error"]["code"], "unauthenticated");

    let duplicate = app
        .json(
            Method::POST,
            "/api/auth/register",
            None,
            json!({
                "email": "ANA@example.com",
                "display_name": "Otra Ana",
                "password": "una-clave-segura",
            }),
        )
        .await;
    assert_eq!(duplicate.status, StatusCode::CONFLICT);
    assert_eq!(duplicate.json()["error"]["code"], "email_taken");

    let logout = app
        .json(Method::POST, "/api/auth/logout", Some(&cookie), json!({}))
        .await;
    assert_eq!(logout.status, StatusCode::NO_CONTENT);
    let after_logout = app.get("/api/auth/me", Some(&cookie)).await;
    assert_eq!(after_logout.status, StatusCode::UNAUTHORIZED);

    let wrong = app
        .json(
            Method::POST,
            "/api/auth/login",
            None,
            json!({ "email": "ana@example.com", "password": "no-es-la-clave" }),
        )
        .await;
    assert_eq!(wrong.status, StatusCode::UNAUTHORIZED);
    assert_eq!(wrong.json()["error"]["code"], "invalid_credentials");

    let login = app
        .json(
            Method::POST,
            "/api/auth/login",
            None,
            json!({ "email": "ana@example.com", "password": "una-clave-segura" }),
        )
        .await;
    assert_eq!(login.status, StatusCode::OK, "{}", login.json());
    let new_cookie = login.cookie("acnube_session").unwrap();
    let me_again = app.get("/api/auth/me", Some(&new_cookie)).await;
    assert_eq!(me_again.status, StatusCode::OK);
}

#[tokio::test]
async fn folders_files_download_move_and_delete() {
    let app = test_app().await;
    let (ana_cookie, _) = app.register("ana@example.com", "Ana").await;
    let (beto_cookie, _) = app.register("beto@example.com", "Beto").await;

    let root = app.get("/api/drive", Some(&ana_cookie)).await;
    assert_eq!(root.status, StatusCode::OK);
    let root_body = root.json();
    assert_eq!(root_body["folder"]["name"], "Mi ACNube");
    assert_eq!(root_body["items"].as_array().unwrap().len(), 0);
    let root_id: Uuid = root_body["folder"]["id"].as_str().unwrap().parse().unwrap();

    let docs = app.create_folder(&ana_cookie, None, "Documentos").await;
    let docs_id: Uuid = docs["id"].as_str().unwrap().parse().unwrap();
    assert_eq!(docs["parent_id"], root_id.to_string());

    let duplicate_root_child = app
        .json(
            Method::POST,
            "/api/folders",
            Some(&ana_cookie),
            json!({ "name": "DOCUMENTOS" }),
        )
        .await;
    assert_eq!(duplicate_root_child.status, StatusCode::CONFLICT);
    assert_eq!(
        duplicate_root_child.json()["error"]["code"],
        "name_conflict"
    );

    let projects = app
        .create_folder(&ana_cookie, Some(docs_id), "Proyectos")
        .await;
    let projects_id: Uuid = projects["id"].as_str().unwrap().parse().unwrap();

    let contents = b"hola desde ACNube\n";
    let upload = app
        .upload(&ana_cookie, Some(docs_id), "notas.txt", contents)
        .await;
    assert_eq!(upload.status, StatusCode::CREATED, "{}", upload.json());
    let file = upload.json()["item"].clone();
    let file_id: Uuid = file["id"].as_str().unwrap().parse().unwrap();
    assert_eq!(file["kind"], "file");
    assert_eq!(file["name"], "notas.txt");
    assert_eq!(file["mime_type"], "text/plain");
    assert_eq!(file["size_bytes"], contents.len());
    assert_eq!(file["parent_id"], docs_id.to_string());

    let duplicate_file = app
        .upload(&ana_cookie, Some(docs_id), "NOTAS.txt", b"otro contenido")
        .await;
    assert_eq!(duplicate_file.status, StatusCode::CONFLICT);
    assert_eq!(duplicate_file.json()["error"]["code"], "name_conflict");
    assert_eq!(
        app.blob_count(),
        1,
        "la subida rechazada no debe dejar blobs"
    );

    let listed = app
        .get(
            &format!("/api/drive?folder_id={docs_id}"),
            Some(&ana_cookie),
        )
        .await;
    assert_eq!(listed.status, StatusCode::OK);
    let listed_body = listed.json();
    let names: Vec<&str> = listed_body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, vec!["Proyectos", "notas.txt"]);
    assert_eq!(listed_body["storage"]["used_bytes"], contents.len());
    let breadcrumbs = listed_body["breadcrumbs"].as_array().unwrap();
    assert_eq!(breadcrumbs[0]["name"], "Mi ACNube");
    assert_eq!(breadcrumbs.last().unwrap()["name"], "Documentos");

    let download = app
        .get(&format!("/api/files/{file_id}/download"), Some(&ana_cookie))
        .await;
    assert_eq!(download.status, StatusCode::OK);
    assert_eq!(download.body, contents);
    let disposition = download.headers["content-disposition"].to_str().unwrap();
    assert!(disposition.starts_with("attachment; filename=\"notas.txt\""));
    assert_eq!(
        download.headers["content-length"],
        contents.len().to_string()
    );

    // Beto no puede ver, descargar, cambiar ni borrar nada de Ana.
    let foreign_folder = app
        .get(
            &format!("/api/drive?folder_id={docs_id}"),
            Some(&beto_cookie),
        )
        .await;
    assert_eq!(foreign_folder.status, StatusCode::NOT_FOUND);
    let foreign_download = app
        .get(
            &format!("/api/files/{file_id}/download"),
            Some(&beto_cookie),
        )
        .await;
    assert_eq!(foreign_download.status, StatusCode::NOT_FOUND);
    let foreign_rename = app
        .json(
            Method::PATCH,
            &format!("/api/items/{file_id}"),
            Some(&beto_cookie),
            json!({ "name": "robado.txt" }),
        )
        .await;
    assert_eq!(foreign_rename.status, StatusCode::NOT_FOUND);
    let foreign_delete = app
        .send(json_request(
            Method::DELETE,
            &format!("/api/items/{file_id}"),
            Some(&beto_cookie),
            Some(ORIGIN),
            None,
        ))
        .await;
    assert_eq!(foreign_delete.status, StatusCode::NOT_FOUND);
    let foreign_upload = app
        .upload(&beto_cookie, Some(docs_id), "intruso.txt", b"no")
        .await;
    assert_eq!(foreign_upload.status, StatusCode::NOT_FOUND);

    let renamed = app
        .json(
            Method::PATCH,
            &format!("/api/items/{file_id}"),
            Some(&ana_cookie),
            json!({ "name": "notas-final.txt" }),
        )
        .await;
    assert_eq!(renamed.status, StatusCode::OK, "{}", renamed.json());
    assert_eq!(renamed.json()["item"]["name"], "notas-final.txt");

    let moved = app
        .json(
            Method::PATCH,
            &format!("/api/items/{file_id}"),
            Some(&ana_cookie),
            json!({ "parent_id": projects_id }),
        )
        .await;
    assert_eq!(moved.status, StatusCode::OK, "{}", moved.json());
    assert_eq!(moved.json()["item"]["parent_id"], projects_id.to_string());

    let cycle_folder = app
        .create_folder(&ana_cookie, Some(projects_id), "Ciclo")
        .await;
    let cycle_id = cycle_folder["id"].as_str().unwrap();
    let cycle_move = app
        .json(
            Method::PATCH,
            &format!("/api/items/{projects_id}"),
            Some(&ana_cookie),
            json!({ "parent_id": cycle_id }),
        )
        .await;
    assert_eq!(cycle_move.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(cycle_move.json()["error"]["code"], "invalid_operation");

    let root_rename = app
        .json(
            Method::PATCH,
            &format!("/api/items/{root_id}"),
            Some(&ana_cookie),
            json!({ "name": "Otro nombre" }),
        )
        .await;
    assert_eq!(root_rename.status, StatusCode::UNPROCESSABLE_ENTITY);
    let root_delete = app
        .send(json_request(
            Method::DELETE,
            &format!("/api/items/{root_id}"),
            Some(&ana_cookie),
            Some(ORIGIN),
            None,
        ))
        .await;
    assert_eq!(root_delete.status, StatusCode::UNPROCESSABLE_ENTITY);

    // Un nombre Unicode llega intacto a la cabecera de descarga.
    let unicode_name = "diseño final.txt";
    let unicode_upload = app
        .upload(
            &ana_cookie,
            Some(docs_id),
            unicode_name,
            b"contenido unicode",
        )
        .await;
    assert_eq!(
        unicode_upload.status,
        StatusCode::CREATED,
        "{}",
        unicode_upload.json()
    );
    let unicode_item = unicode_upload.json()["item"].clone();
    let unicode_id = unicode_item["id"].as_str().unwrap();
    assert_eq!(unicode_item["name"], unicode_name);
    let unicode_download = app
        .get(
            &format!("/api/files/{unicode_id}/download"),
            Some(&ana_cookie),
        )
        .await;
    assert_eq!(unicode_download.status, StatusCode::OK);
    let unicode_disposition = unicode_download.headers["content-disposition"]
        .to_str()
        .unwrap();
    assert!(unicode_disposition.contains("filename*=UTF-8''"));
    assert!(unicode_disposition.contains("dise%C3%B1o%20final.txt"));

    // Borrar Proyectos elimina también el archivo movido y la subcarpeta Ciclo.
    let deleted = app
        .send(json_request(
            Method::DELETE,
            &format!("/api/items/{projects_id}"),
            Some(&ana_cookie),
            Some(ORIGIN),
            None,
        ))
        .await;
    assert_eq!(deleted.status, StatusCode::NO_CONTENT);
    let after_delete = app
        .get(
            &format!("/api/drive?folder_id={docs_id}"),
            Some(&ana_cookie),
        )
        .await
        .json();
    let remaining: Vec<&str> = after_delete["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["name"].as_str().unwrap())
        .collect();
    assert_eq!(remaining, vec![unicode_name]);
    assert_eq!(
        after_delete["storage"]["used_bytes"],
        "contenido unicode".len()
    );
    assert_eq!(app.blob_count(), 1);

    let delete_rest = app
        .send(json_request(
            Method::DELETE,
            &format!("/api/items/{unicode_id}"),
            Some(&ana_cookie),
            Some(ORIGIN),
            None,
        ))
        .await;
    assert_eq!(delete_rest.status, StatusCode::NO_CONTENT);
    let empty = app.get("/api/drive", Some(&ana_cookie)).await.json();
    assert_eq!(empty["storage"]["used_bytes"], 0);
    assert_eq!(app.blob_count(), 0);
}

#[tokio::test]
async fn size_limit_quota_and_delete_accounting() {
    let app = test_app().await;
    let (cookie, _) = app.register("cuota@example.com", "Cuota").await;

    let first = vec![b'a'; 400 * 1024];
    let uploaded = app.upload(&cookie, None, "primero.bin", &first).await;
    assert_eq!(uploaded.status, StatusCode::CREATED, "{}", uploaded.json());
    let first_id = uploaded.json()["item"]["id"].as_str().unwrap().to_string();

    let second = vec![b'b'; 400 * 1024];
    let over_quota = app.upload(&cookie, None, "segundo.bin", &second).await;
    assert_eq!(over_quota.status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(over_quota.json()["error"]["code"], "quota_exceeded");
    assert_eq!(
        app.blob_count(),
        1,
        "la cuota rechazada no debe dejar blobs"
    );

    let over_file_limit = app
        .upload(
            &cookie,
            None,
            "demasiado.bin",
            &vec![b'c'; (TEST_MAX_UPLOAD as usize) + 1],
        )
        .await;
    assert_eq!(over_file_limit.status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(over_file_limit.json()["error"]["code"], "file_too_large");
    assert_eq!(app.blob_count(), 1);

    let empty = app.upload(&cookie, None, "vacío.txt", b"").await;
    assert_eq!(empty.status, StatusCode::CREATED, "{}", empty.json());
    assert_eq!(empty.json()["item"]["size_bytes"], 0);
    let empty_id = empty.json()["item"]["id"].as_str().unwrap().to_string();

    let delete_first = app
        .send(json_request(
            Method::DELETE,
            &format!("/api/items/{first_id}"),
            Some(&cookie),
            Some(ORIGIN),
            None,
        ))
        .await;
    assert_eq!(delete_first.status, StatusCode::NO_CONTENT);
    let again = app.upload(&cookie, None, "de-nuevo.bin", &second).await;
    assert_eq!(again.status, StatusCode::CREATED, "{}", again.json());
    let drive = app.get("/api/drive", Some(&cookie)).await.json();
    assert_eq!(drive["storage"]["used_bytes"], second.len());

    let delete_empty = app
        .send(json_request(
            Method::DELETE,
            &format!("/api/items/{empty_id}"),
            Some(&cookie),
            Some(ORIGIN),
            None,
        ))
        .await;
    assert_eq!(delete_empty.status, StatusCode::NO_CONTENT);
    assert_eq!(app.blob_count(), 1);
}

#[tokio::test]
async fn concurrent_uploads_cannot_exceed_quota() {
    let app = test_app().await;
    let (cookie, _) = app.register("concurrente@example.com", "Concurrente").await;
    let first_payload = vec![b'x'; 400 * 1024];
    let second_payload = vec![b'y'; 400 * 1024];
    let first_request = upload_request(&cookie, None, "uno.bin", &first_payload);
    let second_request = upload_request(&cookie, None, "dos.bin", &second_payload);

    let (first, second) = tokio::join!(app.send(first_request), app.send(second_request));
    let statuses = [first.status, second.status];
    assert!(statuses.contains(&StatusCode::CREATED), "{:?}", statuses);
    assert!(
        statuses.contains(&StatusCode::PAYLOAD_TOO_LARGE),
        "{:?}",
        statuses
    );
    let (winner, loser) = if first.status == StatusCode::CREATED {
        (&first, &second)
    } else {
        (&second, &first)
    };
    assert_eq!(winner.json()["item"]["size_bytes"], 400 * 1024);
    assert_eq!(loser.json()["error"]["code"], "quota_exceeded");

    let drive = app.get("/api/drive", Some(&cookie)).await.json();
    assert_eq!(drive["items"].as_array().unwrap().len(), 1);
    assert_eq!(drive["storage"]["used_bytes"], 400 * 1024);
    assert_eq!(app.blob_count(), 1);
}

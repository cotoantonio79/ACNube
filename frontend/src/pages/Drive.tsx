import { A, useNavigate, useParams } from "@solidjs/router";
import {
  createEffect,
  createResource,
  createSignal,
  For,
  Show,
} from "solid-js";

import {
  api,
  ApiError,
  getErrorMessage,
  uploadFile,
  type DriveItem,
} from "../api";
import { useAuth } from "../auth";
import { Brand } from "../components/Brand";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Icon } from "../components/Icon";
import { ItemRow } from "../components/ItemRow";
import { MoveDialog } from "../components/MoveDialog";
import { NameDialog } from "../components/NameDialog";
import { Splash } from "../components/Splash";
import { UploadQueue, type UploadTask } from "../components/UploadQueue";
import { clampPercent, formatBytes, initials, itemsSummary } from "../format";

type DialogState =
  | { type: "new-folder"; parentId: string }
  | { type: "rename"; item: DriveItem }
  | { type: "move"; item: DriveItem }
  | { type: "delete"; item: DriveItem };

interface PendingUpload {
  taskId: string;
  file: File;
  folderId: string | undefined;
}

function folderHref(folderId: string): string {
  return `/drive/${folderId}`;
}

export function DrivePage() {
  const auth = useAuth();
  const navigate = useNavigate();

  createEffect(() => {
    if (auth.ready() && !auth.user()) {
      navigate("/login", { replace: true });
    }
  });

  return (
    <Show when={auth.ready() && auth.user()} fallback={<Splash />}>
      <DriveWorkspace />
    </Show>
  );
}

function DriveWorkspace() {
  const auth = useAuth();
  const navigate = useNavigate();
  const params = useParams();

  const folderId = () => params.folderId?.trim() || undefined;
  // El objeto siempre es truthy: createResource no ejecuta el fetcher con undefined.
  const [drive, { refetch }] = createResource(
    () => ({ id: folderId() }),
    (source) => api.getDrive(source.id),
  );
  const [sidebarOpen, setSidebarOpen] = createSignal(false);
  const [dialog, setDialog] = createSignal<DialogState | null>(null);
  const [uploads, setUploads] = createSignal<UploadTask[]>([]);
  const [banner, setBanner] = createSignal<string | null>(null);
  const [dragging, setDragging] = createSignal(false);

  let fileInput!: HTMLInputElement;
  let uploadSequence = 0;
  let uploadWorkerRunning = false;
  let pendingUploads: PendingUpload[] = [];
  let dragDepth = 0;

  const closeSidebar = () => setSidebarOpen(false);

  const handleUnauthorized = () => {
    pendingUploads = [];
    setDialog(null);
    auth.clearUser();
    navigate("/login", { replace: true });
  };

  createEffect(() => {
    const error = drive.error;
    if (error instanceof ApiError && error.status === 401) {
      handleUnauthorized();
    }
  });

  async function refreshList() {
    try {
      await refetch();
    } catch {
      // El error queda disponible en `drive.error` y se muestra en la vista.
    }
  }

  async function runMutation(operation: () => Promise<unknown>) {
    try {
      await operation();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleUnauthorized();
      }
      throw error;
    }
    await refreshList();
  }

  const openNewFolder = () => {
    const current = drive();
    if (!current || drive.loading) return;
    setDialog({ type: "new-folder", parentId: current.folder.id });
  };

  const openRename = (item: DriveItem) => setDialog({ type: "rename", item });
  const openMove = (item: DriveItem) => setDialog({ type: "move", item });
  const openDelete = (item: DriveItem) => setDialog({ type: "delete", item });

  const triggerFilePicker = () => {
    if (!drive() || drive.loading) return;
    fileInput.click();
  };

  const handleFileInput = (event: Event & { currentTarget: HTMLInputElement }) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length > 0) enqueueUploads(files);
  };

  function updateUpload(taskId: string, patch: Partial<UploadTask>) {
    setUploads((previous) =>
      previous.map((task) => (task.id === taskId ? { ...task, ...patch } : task)),
    );
  }

  function enqueueUploads(files: File[]) {
    if (files.length === 0) return;
    const targetFolderId = drive()?.folder.id;
    const tasks: UploadTask[] = files.map((file) => ({
      id: `upload-${++uploadSequence}`,
      name: file.name,
      size: file.size,
      progress: 0,
      status: "queued",
    }));

    setUploads((previous) =>
      uploadWorkerRunning ? [...previous, ...tasks] : tasks,
    );
    files.forEach((file, index) => {
      pendingUploads.push({
        taskId: tasks[index].id,
        file,
        folderId: targetFolderId,
      });
    });
    void processUploadQueue();
  }

  async function processUploadQueue() {
    if (uploadWorkerRunning) return;
    uploadWorkerRunning = true;
    try {
      while (pendingUploads.length > 0) {
        const next = pendingUploads.shift()!;
        updateUpload(next.taskId, { status: "uploading", progress: 0 });
        try {
          await uploadFile(next.file, next.folderId, (progress) => {
            updateUpload(next.taskId, { progress });
          });
          updateUpload(next.taskId, { status: "done", progress: 100 });
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            handleUnauthorized();
          }
          updateUpload(next.taskId, {
            status: "error",
            error: getErrorMessage(error),
          });
        }
      }
    } finally {
      uploadWorkerRunning = false;
      await refreshList();
      // Si se añadieron archivos mientras se refrescaba la vista, continúa la cola.
      if (pendingUploads.length > 0) void processUploadQueue();
    }
  }

  const handleLogout = async () => {
    setBanner(null);
    try {
      await auth.logout();
      navigate("/login", { replace: true });
    } catch (error) {
      setBanner(getErrorMessage(error));
    }
  };

  function handleDragEnter(event: DragEvent) {
    if (!drive() || drive.loading || !event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    dragDepth += 1;
    setDragging(true);
  }

  function handleDragOver(event: DragEvent) {
    if (!drive() || drive.loading || !event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(event: DragEvent) {
    if (!event.dataTransfer?.types.includes("Files")) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) setDragging(false);
  }

  function handleDrop(event: DragEvent) {
    if (!drive() || drive.loading || !event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    dragDepth = 0;
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) enqueueUploads(files);
  }

  return (
    <div class="drive-app" classList={{ "sidebar-open": sidebarOpen() }}>
      <aside class="drive-sidebar" id="drive-sidebar">
        <div class="sidebar-head">
          <Brand />
          <button
            type="button"
            class="icon-button sidebar-close"
            onClick={closeSidebar}
            aria-label="Cerrar menú lateral"
            title="Cerrar menú"
          >
            <Icon name="x" />
          </button>
        </div>

        <div class="sidebar-actions">
          <button
            type="button"
            class="button button-primary button-wide"
            onClick={triggerFilePicker}
            disabled={!drive() || drive.loading}
          >
            <Icon name="upload" size={19} />
            Subir archivos
          </button>
          <button
            type="button"
            class="button button-secondary button-wide"
            onClick={openNewFolder}
            disabled={!drive() || drive.loading}
          >
            <Icon name="folderPlus" size={19} />
            Nueva carpeta
          </button>
          <input
            ref={fileInput}
            class="sr-only"
            type="file"
            multiple
            tabindex="-1"
            aria-hidden="true"
            onChange={handleFileInput}
          />
        </div>

        <nav class="sidebar-nav" aria-label="Navegación principal">
          <A
            href="/drive"
            class="nav-item"
            activeClass="is-active"
            onClick={closeSidebar}
          >
            <Icon name="drive" size={20} />
            <span>Mi unidad</span>
            <span class="nav-dot" aria-hidden="true" />
          </A>
        </nav>

        <div class="sidebar-spacer" />

        <Show
          when={drive()?.storage}
          fallback={
            <div class="storage-card storage-card-loading" aria-hidden="true">
              <div class="skeleton skeleton-line skeleton-short" />
              <div class="skeleton skeleton-line" />
              <div class="skeleton skeleton-bar" />
            </div>
          }
        >
          {(storage) => {
            const percent = () =>
              clampPercent(storage().used_bytes, storage().quota_bytes);
            const remaining = () =>
              Math.max(0, storage().quota_bytes - storage().used_bytes);
            return (
              <section class="storage-card" aria-label="Uso de almacenamiento">
                <div class="storage-head">
                  <span class="storage-icon" aria-hidden="true">
                    <Icon name="drive" size={18} />
                  </span>
                  <div>
                    <strong>Almacenamiento</strong>
                    <small>
                      {formatBytes(storage().used_bytes)} de{" "}
                      {formatBytes(storage().quota_bytes)}
                    </small>
                  </div>
                </div>
                <div
                  class="progress-track"
                  role="progressbar"
                  aria-label="Espacio utilizado"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow={Math.round(percent())}
                >
                  <div
                    class="progress-fill"
                    classList={{ "is-high": percent() >= 90 }}
                    style={{ width: `${percent()}%` }}
                  />
                </div>
                <p class="storage-note">
                  {remaining() > 0
                    ? `Te quedan ${formatBytes(remaining())} disponibles`
                    : "Has alcanzado tu cuota de almacenamiento"}
                </p>
              </section>
            );
          }}
        </Show>
      </aside>

      <Show when={sidebarOpen()}>
        <button
          type="button"
          class="sidebar-scrim"
          aria-label="Cerrar menú lateral"
          onClick={closeSidebar}
        />
      </Show>

      <main class="drive-main">
        <header class="drive-topbar">
          <div class="topbar-left">
            <button
              type="button"
              class="icon-button menu-button"
              aria-label="Abrir menú lateral"
              aria-controls="drive-sidebar"
              aria-expanded={sidebarOpen()}
              onClick={() => setSidebarOpen((value) => !value)}
            >
              <Icon name="menu" />
            </button>

            <nav class="breadcrumbs" aria-label="Ruta de carpetas">
              <Show
                when={drive()?.breadcrumbs}
                fallback={<span class="crumb-current">Mi unidad</span>}
              >
                {(breadcrumbs) => (
                  <For each={breadcrumbs()}>
                    {(crumb, index) => (
                      <>
                        <Show when={index() > 0}>
                          <span class="crumb-separator" aria-hidden="true">
                            <Icon name="chevronRight" size={14} />
                          </span>
                        </Show>
                        <Show
                          when={index() < breadcrumbs().length - 1}
                          fallback={
                            <span class="crumb-current" aria-current="page">
                              {crumb.name}
                            </span>
                          }
                        >
                          <A
                            class="crumb-link"
                            href={
                              index() === 0 ? "/drive" : folderHref(crumb.id)
                            }
                            onClick={closeSidebar}
                          >
                            {crumb.name}
                          </A>
                        </Show>
                      </>
                    )}
                  </For>
                )}
              </Show>
            </nav>
          </div>

          <div class="user-area">
            <div class="user-chip">
              <span class="avatar" aria-hidden="true">
                {initials(auth.user()?.display_name ?? "")}
              </span>
              <span class="user-name">{auth.user()?.display_name}</span>
            </div>
            <button
              type="button"
              class="icon-button logout-button"
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              onClick={() => void handleLogout()}
            >
              <Icon name="logout" size={19} />
            </button>
          </div>
        </header>

        <Show when={banner()}>
          {(message) => (
            <div class="inline-error page-banner" role="alert">
              <Icon name="alert" size={19} />
              <span>{message()}</span>
              <button
                type="button"
                class="icon-button"
                aria-label="Cerrar aviso"
                onClick={() => setBanner(null)}
              >
                <Icon name="x" size={17} />
              </button>
            </div>
          )}
        </Show>

        <section
          class="file-surface"
          classList={{ "is-dragging": dragging() }}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <Show when={dragging()}>
            <div class="drop-overlay" aria-hidden="true">
              <span class="drop-illustration">
                <Icon name="upload" size={30} />
              </span>
              <strong>Suelta para subir</strong>
              <span>Los archivos se guardarán en esta carpeta.</span>
            </div>
          </Show>

          <Show when={!drive.loading} fallback={<FolderLoading />}>
            <Show
              when={drive.error}
              fallback={
                <Show when={drive()}>
                  {(data) => (
                    <>
                      <div class="folder-heading">
                        <div>
                          <span class="section-eyebrow">
                            {data().folder.parent_id === null ? "MI UNIDAD" : "CARPETA"}
                          </span>
                          <h1>{data().folder.name}</h1>
                          <p class="folder-meta">
                            {itemsSummary(data().items.length)}
                          </p>
                        </div>
                        <div class="mobile-actions">
                          <button
                            type="button"
                            class="button button-secondary button-small"
                            onClick={openNewFolder}
                          >
                            <Icon name="folderPlus" size={17} />
                            Nueva carpeta
                          </button>
                          <button
                            type="button"
                            class="button button-primary button-small"
                            onClick={triggerFilePicker}
                          >
                            <Icon name="upload" size={17} />
                            Subir
                          </button>
                        </div>
                      </div>

                      <Show
                        when={data().items.length > 0}
                        fallback={
                          <div class="empty-state">
                            <div class="empty-illustration" aria-hidden="true">
                              <span class="empty-cloud">
                                <Icon name="drive" size={42} />
                              </span>
                              <span class="empty-folder">
                                <Icon name="folder" size={36} />
                              </span>
                              <span class="empty-spark empty-spark-one" />
                              <span class="empty-spark empty-spark-two" />
                            </div>
                            <h2>Esta carpeta está vacía</h2>
                            <p>
                              Arrastra tus archivos aquí o elige una opción para
                              empezar a llenarla.
                            </p>
                            <div class="empty-actions">
                              <button
                                type="button"
                                class="button button-primary"
                                onClick={triggerFilePicker}
                              >
                                <Icon name="upload" size={18} />
                                Subir archivos
                              </button>
                              <button
                                type="button"
                                class="button button-secondary"
                                onClick={openNewFolder}
                              >
                                <Icon name="folderPlus" size={18} />
                                Nueva carpeta
                              </button>
                            </div>
                          </div>
                        }
                      >
                        <div
                          class="file-table"
                          role="table"
                          aria-label={`Contenido de ${data().folder.name}`}
                        >
                          <div class="file-table-head" role="row">
                            <div role="columnheader">
                              <span class="sr-only">Tipo</span>
                            </div>
                            <div role="columnheader">Nombre</div>
                            <div class="col-modified" role="columnheader">
                              Modificado
                            </div>
                            <div class="col-size" role="columnheader">
                              Tamaño
                            </div>
                            <div role="columnheader">
                              <span class="sr-only">Acciones</span>
                            </div>
                          </div>
                          <For each={data().items}>
                            {(item) => (
                              <ItemRow
                                item={item}
                                onRename={openRename}
                                onMove={openMove}
                                onDelete={openDelete}
                              />
                            )}
                          </For>
                        </div>
                      </Show>
                    </>
                  )}
                </Show>
              }
            >
              {(error) => (
                <div class="state-card">
                  <span class="state-icon state-icon-error" aria-hidden="true">
                    <Icon name="alert" size={28} />
                  </span>
                  <h2>No pudimos abrir esta carpeta</h2>
                  <p>{getErrorMessage(error())}</p>
                  <div class="state-actions">
                    <button
                      type="button"
                      class="button button-primary"
                      onClick={() => void refreshList()}
                    >
                      Reintentar
                    </button>
                    <button
                      type="button"
                      class="button button-secondary"
                      onClick={() => navigate("/drive")}
                    >
                      Ir a Mi unidad
                    </button>
                  </div>
                </div>
              )}
            </Show>
          </Show>
        </section>
      </main>

      <Show when={uploads().length > 0}>
        <UploadQueue tasks={uploads()} onDismiss={() => setUploads([])} />
      </Show>

      <Show when={dialog()} keyed>
        {(state) => {
          switch (state.type) {
            case "new-folder":
              return (
                <NameDialog
                  title="Nueva carpeta"
                  description="Ponle un nombre claro para encontrarla fácilmente."
                  placeholder="Por ejemplo: Documentos"
                  confirmLabel="Crear carpeta"
                  busyLabel="Creando…"
                  onClose={() => setDialog(null)}
                  onSubmit={async (name) => {
                    await runMutation(() => api.createFolder(name, state.parentId));
                    setDialog(null);
                  }}
                />
              );
            case "rename":
              return (
                <NameDialog
                  title="Renombrar"
                  description="El cambio se aplicará solo a este elemento."
                  initialValue={state.item.name}
                  confirmLabel="Guardar nombre"
                  busyLabel="Guardando…"
                  onClose={() => setDialog(null)}
                  onSubmit={async (name) => {
                    await runMutation(() => api.renameItem(state.item.id, name));
                    setDialog(null);
                  }}
                />
              );
            case "move":
              return (
                <MoveDialog
                  item={state.item}
                  onClose={() => setDialog(null)}
                  onSubmit={async (parentId) => {
                    await runMutation(() => api.moveItem(state.item.id, parentId));
                    setDialog(null);
                  }}
                />
              );
            case "delete":
              return (
                <ConfirmDialog
                  title="Eliminar elemento"
                  confirmLabel="Sí, eliminar"
                  busyLabel="Eliminando…"
                  onClose={() => setDialog(null)}
                  onConfirm={async () => {
                    await runMutation(() => api.deleteItem(state.item.id));
                    setDialog(null);
                  }}
                >
                  <p>
                    ¿Seguro que quieres eliminar{" "}
                    <strong>«{state.item.name}»</strong>?
                  </p>
                  <p class="confirm-detail">
                    {state.item.kind === "folder"
                      ? "También se eliminará todo el contenido que hay dentro. Esta acción no se puede deshacer."
                      : "El archivo se borrará definitivamente. Esta acción no se puede deshacer."}
                  </p>
                </ConfirmDialog>
              );
          }
        }}
      </Show>
    </div>
  );
}

function FolderLoading() {
  return (
    <div class="folder-loading" role="status" aria-label="Cargando carpeta">
      <span class="sr-only">Cargando carpeta…</span>
      <div class="skeleton skeleton-title" />
      <div class="skeleton skeleton-subtitle" />
      <div class="loading-rows" aria-hidden="true">
        <For each={[0, 1, 2, 3]}>
          {() => (
            <div class="loading-row">
              <div class="skeleton skeleton-icon" />
              <div class="loading-row-text">
                <div class="skeleton skeleton-line skeleton-line-name" />
                <div class="skeleton skeleton-line skeleton-line-meta" />
              </div>
              <div class="skeleton skeleton-line skeleton-line-date" />
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

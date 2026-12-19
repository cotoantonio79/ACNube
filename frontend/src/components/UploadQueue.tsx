import { For, Show } from "solid-js";

import { formatBytes } from "../format";
import { Icon } from "./Icon";

export type UploadStatus = "queued" | "uploading" | "done" | "error";

export interface UploadTask {
  id: string;
  name: string;
  size: number;
  progress: number;
  status: UploadStatus;
  error?: string;
}

interface UploadQueueProps {
  tasks: UploadTask[];
  onDismiss: () => void;
}

export function UploadQueue(props: UploadQueueProps) {
  const isActive = () =>
    props.tasks.some((task) => task.status === "queued" || task.status === "uploading");
  const hasErrors = () => props.tasks.some((task) => task.status === "error");

  const heading = () => {
    if (isActive()) return "Subiendo archivos";
    return hasErrors() ? "Subidas con incidencias" : "Subidas completadas";
  };

  const statusText = (task: UploadTask): string => {
    switch (task.status) {
      case "queued":
        return "En cola";
      case "uploading":
        return `Subiendo · ${Math.round(task.progress)} %`;
      case "done":
        return "Listo";
      case "error":
        return task.error ?? "No se pudo subir";
    }
  };

  return (
    <section class="upload-panel" aria-label="Cola de subidas" aria-live="polite">
      <header class="upload-panel-head">
        <div class="upload-panel-title">
          <span class="upload-panel-icon" aria-hidden="true">
            <Show when={isActive()} fallback={<Icon name={hasErrors() ? "alert" : "check"} size={18} />}>
              <Icon name="upload" size={18} />
            </Show>
          </span>
          <div>
            <strong>{heading()}</strong>
            <small>{props.tasks.length === 1 ? "1 archivo" : `${props.tasks.length} archivos`}</small>
          </div>
        </div>
        <Show when={!isActive()}>
          <button
            type="button"
            class="icon-button"
            onClick={props.onDismiss}
            aria-label="Cerrar panel de subidas"
            title="Cerrar"
          >
            <Icon name="x" size={18} />
          </button>
        </Show>
      </header>

      <ul class="upload-list">
        <For each={props.tasks}>
          {(task) => (
            <li class="upload-item" classList={{ "has-error": task.status === "error" }}>
              <div class="upload-item-row">
                <span class="upload-status-dot" classList={{
                  "is-done": task.status === "done",
                  "is-error": task.status === "error",
                  "is-uploading": task.status === "uploading" || task.status === "queued",
                }} aria-hidden="true">
                  <Show when={task.status === "done"} fallback={
                    <Show when={task.status === "error"} fallback={<span class="spinner spinner-tiny" />}>
                      <Icon name="alert" size={13} />
                    </Show>
                  }>
                    <Icon name="check" size={13} />
                  </Show>
                </span>
                <div class="upload-item-text">
                  <strong title={task.name}>{task.name}</strong>
                  <small>{formatBytes(task.size)}</small>
                </div>
                <span class="upload-item-status">{statusText(task)}</span>
              </div>
              <Show when={task.status === "uploading" || task.status === "queued"}>
                <div
                  class="progress-track progress-track-small"
                  role="progressbar"
                  aria-label={`Progreso de ${task.name}`}
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow={Math.round(task.progress)}
                >
                  <div class="progress-fill" style={{ width: `${task.progress}%` }} />
                </div>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}


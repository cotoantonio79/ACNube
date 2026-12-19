import { createResource, createSignal, For, Show } from "solid-js";

import { api, getErrorMessage, type DriveItem } from "../api";
import { buildFolderOptions } from "../folder-options";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

interface MoveDialogProps {
  item: DriveItem;
  onSubmit: (parentId: string) => Promise<void>;
  onClose: () => void;
}

export function MoveDialog(props: MoveDialogProps) {
  const [folders, { refetch: retryFolders }] = createResource(() => api.getFolders());
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  const options = () => {
    const response = folders();
    return response ? buildFolderOptions(response.folders, props.item) : [];
  };

  const close = () => {
    if (!busy()) props.onClose();
  };

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    const destination = selectedId();
    if (!destination || busy()) {
      if (!destination) setError("Elige una carpeta de destino.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await props.onSubmit(destination);
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Mover «${props.item.name}»`} onClose={close} wide>
      <form class="dialog-form" onSubmit={handleSubmit} novalidate>
        <p class="dialog-description">
          Elige la carpeta donde quieres guardar este elemento.
        </p>

        <div class="move-picker">
          <Show
            when={!folders.loading}
            fallback={
              <div class="move-loading">
                <span class="spinner" aria-hidden="true" />
                <span>Cargando carpetas…</span>
              </div>
            }
          >
            <Show
              when={!folders.error}
              fallback={
                <div class="inline-error" role="alert">
                  <Icon name="alert" size={20} />
                  <span>No se pudieron cargar las carpetas.</span>
                  <button
                    type="button"
                    class="button button-tertiary button-small"
                    onClick={() => void retryFolders()}
                  >
                    Reintentar
                  </button>
                </div>
              }
            >
              <fieldset class="move-list">
                <legend class="sr-only">Carpetas de destino</legend>
                <For each={options()}>
                  {(option) => (
                    <label
                      class="move-option"
                      classList={{
                        "is-disabled": option.disabled,
                        "is-selected": selectedId() === option.id,
                      }}
                    >
                      <input
                        type="radio"
                        name="destination"
                        value={option.id}
                        checked={selectedId() === option.id}
                        disabled={option.disabled || busy()}
                        onChange={() => {
                          setSelectedId(option.id);
                          setError(null);
                        }}
                      />
                      <span class="move-option-icon" aria-hidden="true">
                        <Icon name="folder" size={20} />
                      </span>
                      <span class="move-option-text">
                        <strong>{option.path}</strong>
                        <Show when={option.hint}>
                          <small>{option.hint}</small>
                        </Show>
                      </span>
                      <Show when={selectedId() === option.id}>
                        <span class="move-option-check" aria-hidden="true">
                          <Icon name="check" size={16} />
                        </span>
                      </Show>
                    </label>
                  )}
                </For>
              </fieldset>
            </Show>
          </Show>
        </div>

        <Show when={error()}>
          {(message) => (
            <div class="form-error form-error-compact" role="alert">
              <Icon name="alert" size={18} />
              <span>{message()}</span>
            </div>
          )}
        </Show>

        <div class="dialog-actions">
          <button
            type="button"
            class="button button-secondary"
            onClick={close}
            disabled={busy()}
          >
            Cancelar
          </button>
          <button
            type="submit"
            class="button button-primary"
            disabled={busy() || !selectedId() || folders.loading || Boolean(folders.error)}
          >
            <Show when={busy()}>
              <span class="spinner spinner-small" aria-hidden="true" />
            </Show>
            {busy() ? "Moviendo…" : "Mover aquí"}
          </button>
        </div>
      </form>
    </Modal>
  );
}


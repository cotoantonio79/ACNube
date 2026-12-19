import { createSignal, Show } from "solid-js";

import { getErrorMessage } from "../api";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

interface NameDialogProps {
  title: string;
  description?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel: string;
  busyLabel: string;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}

export function NameDialog(props: NameDialogProps) {
  const [name, setName] = createSignal(props.initialValue ?? "");
  const [error, setError] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  const close = () => {
    if (!busy()) props.onClose();
  };

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy()) return;

    const value = name().trim();
    if (!value) {
      setError("Escribe un nombre para continuar.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await props.onSubmit(value);
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={props.title} onClose={close}>
      <form class="dialog-form" onSubmit={handleSubmit} novalidate>
        <Show when={props.description}>
          <p class="dialog-description">{props.description}</p>
        </Show>

        <label class="field">
          <span class="field-label">Nombre</span>
          <input
            class="text-input"
            type="text"
            value={name()}
            onInput={(event) => setName(event.currentTarget.value)}
            placeholder={props.placeholder ?? "Escribe un nombre"}
            maxlength="255"
            autocomplete="off"
            autofocus
            disabled={busy()}
          />
        </label>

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
          <button type="submit" class="button button-primary" disabled={busy()}>
            <Show when={busy()}>
              <span class="spinner spinner-small" aria-hidden="true" />
            </Show>
            {busy() ? props.busyLabel : props.confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}


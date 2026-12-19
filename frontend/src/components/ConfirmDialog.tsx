import { createSignal, Show, type JSX } from "solid-js";

import { getErrorMessage } from "../api";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

interface ConfirmDialogProps {
  title: string;
  confirmLabel: string;
  busyLabel: string;
  children: JSX.Element;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const close = () => {
    if (!busy()) props.onClose();
  };

  const handleConfirm = async () => {
    if (busy()) return;
    setBusy(true);
    setError(null);
    try {
      await props.onConfirm();
    } catch (confirmError) {
      setError(getErrorMessage(confirmError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={props.title} onClose={close}>
      <div class="confirm-body">
        <div class="confirm-warning" aria-hidden="true">
          <Icon name="trash" size={22} />
        </div>
        <div class="confirm-copy">{props.children}</div>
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
          type="button"
          class="button button-danger"
          onClick={() => void handleConfirm()}
          disabled={busy()}
        >
          <Show when={busy()}>
            <span class="spinner spinner-small" aria-hidden="true" />
          </Show>
          {busy() ? props.busyLabel : props.confirmLabel}
        </button>
      </div>
    </Modal>
  );
}


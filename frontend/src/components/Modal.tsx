import { onCleanup, onMount, type JSX } from "solid-js";
import { Portal } from "solid-js/web";

import { Icon } from "./Icon";

interface ModalProps {
  title: string;
  onClose: () => void;
  children: JSX.Element;
  wide?: boolean;
}

export function Modal(props: ModalProps) {
  let panel!: HTMLDivElement;
  const previouslyFocused =
    typeof document !== "undefined"
      ? (document.activeElement as HTMLElement | null)
      : null;

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onClose();
    }
  };

  onMount(() => {
    document.addEventListener("keydown", handleKeyDown);
    panel.focus();
  });

  onCleanup(() => {
    document.removeEventListener("keydown", handleKeyDown);
    previouslyFocused?.focus?.();
  });

  return (
    <Portal>
      <div
        class="modal-backdrop"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) props.onClose();
        }}
      >
        <div
          ref={panel}
          class="modal-panel"
          classList={{ "modal-panel-wide": props.wide }}
          role="dialog"
          aria-modal="true"
          aria-label={props.title}
          tabindex="-1"
        >
          <header class="modal-head">
            <h2>{props.title}</h2>
            <button
              type="button"
              class="icon-button"
              onClick={props.onClose}
              aria-label="Cerrar"
              title="Cerrar"
            >
              <Icon name="x" />
            </button>
          </header>
          <div class="modal-body">{props.children}</div>
        </div>
      </div>
    </Portal>
  );
}


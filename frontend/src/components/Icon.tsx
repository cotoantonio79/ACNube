import type { JSX } from "solid-js";

export type IconName =
  | "upload"
  | "folderPlus"
  | "folder"
  | "drive"
  | "logout"
  | "menu"
  | "x"
  | "pencil"
  | "move"
  | "trash"
  | "alert"
  | "check"
  | "shield"
  | "sparkles"
  | "chevronRight"
  | "info";

// Cada icono es una función para que Solid cree nodos nuevos en cada uso.
const icons: Record<IconName, () => JSX.Element> = {
  upload: () => (
    <>
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
    </>
  ),
  folderPlus: () => (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M12 11v5" />
      <path d="M9.5 13.5h5" />
    </>
  ),
  folder: () => (
    <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
  ),
  drive: () => (
    <path d="M7 18a4 4 0 0 1-.8-7.92A5.5 5.5 0 0 1 17 9.2 4.5 4.5 0 0 1 17.5 18Z" />
  ),
  logout: () => (
    <>
      <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4" />
      <path d="m15 16 4-4-4-4" />
      <path d="M19 12H9" />
    </>
  ),
  menu: () => (
    <>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </>
  ),
  x: () => (
    <>
      <path d="m6 6 12 12" />
      <path d="M18 6 6 18" />
    </>
  ),
  pencil: () => (
    <>
      <path d="M4 20h4l10.5-10.5a2.12 2.12 0 0 0-3-3L5 17v3Z" />
      <path d="m13.5 7.5 3 3" />
    </>
  ),
  move: () => (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M9 13h6" />
      <path d="m12.5 10.5 2.5 2.5-2.5 2.5" />
    </>
  ),
  trash: () => (
    <>
      <path d="M4 7h16" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="m6 7 .8 12a2 2 0 0 0 2 1.8h6.4a2 2 0 0 0 2-1.8L18 7" />
      <path d="M10 11v5" />
      <path d="M14 11v5" />
    </>
  ),
  alert: () => (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5" />
      <path d="M12 16.5h.01" />
    </>
  ),
  check: () => <path d="m5 12 4.5 4.5L19 7" />,
  shield: () => (
    <>
      <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  sparkles: () => (
    <>
      <path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7Z" />
      <path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z" />
    </>
  ),
  chevronRight: () => <path d="m9 6 6 6-6 6" />,
  info: () => (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 7.5h.01" />
    </>
  ),
};

interface IconProps {
  name: IconName;
  size?: number;
  class?: string;
}

export function Icon(props: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={props.size ?? 20}
      height={props.size ?? 20}
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class={props.class}
    >
      {icons[props.name]()}
    </svg>
  );
}

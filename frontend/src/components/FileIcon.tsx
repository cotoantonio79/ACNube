import { Show } from "solid-js";

import type { DriveItem } from "../api";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "heic"]);
const DOCUMENT_EXTENSIONS = new Set(["doc", "docx", "odt", "txt", "rtf", "md"]);
const SHEET_EXTENSIONS = new Set(["xls", "xlsx", "ods", "csv"]);
const ARCHIVE_EXTENSIONS = new Set(["zip", "rar", "7z", "tar", "gz"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "flac", "m4a"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "mkv", "avi", "webm"]);
const CODE_EXTENSIONS = new Set(["js", "ts", "tsx", "jsx", "rs", "json", "html", "css", "py"]);

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

function toneOf(item: DriveItem): string {
  if (item.kind === "folder") return "folder";
  const extension = extensionOf(item.name);
  if (extension === "pdf") return "rose";
  if (IMAGE_EXTENSIONS.has(extension)) return "green";
  if (DOCUMENT_EXTENSIONS.has(extension)) return "blue";
  if (SHEET_EXTENSIONS.has(extension)) return "green";
  if (ARCHIVE_EXTENSIONS.has(extension)) return "amber";
  if (AUDIO_EXTENSIONS.has(extension)) return "violet";
  if (VIDEO_EXTENSIONS.has(extension)) return "pink";
  if (CODE_EXTENSIONS.has(extension)) return "indigo";
  return "slate";
}

interface FileIconProps {
  item: DriveItem;
}

export function FileIcon(props: FileIconProps) {
  const extension = () => extensionOf(props.item.name);
  const label = () => {
    const value = extension();
    return value ? value.slice(0, 4).toUpperCase() : "FILE";
  };

  return (
    <span class={`file-icon tone-${toneOf(props.item)}`} aria-hidden="true">
      <Show
        when={props.item.kind === "folder"}
        fallback={
          <>
            <svg
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              class="document-svg"
            >
              <path
                d="M8 4.5h10l6 6V26a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 7 26V6a1.5 1.5 0 0 1 1-1.5Z"
                fill="currentColor"
                fill-opacity="0.16"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linejoin="round"
              />
              <path
                d="M18 4.5v6h6"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linejoin="round"
              />
            </svg>
            <span class="file-ext">{label()}</span>
          </>
        }
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          class="folder-svg"
        >
          <path
            d="M4 10.5A3.5 3.5 0 0 1 7.5 7h5.2a3 3 0 0 1 2.35 1.13L16.8 10H24.5A3.5 3.5 0 0 1 28 13.5v9A3.5 3.5 0 0 1 24.5 26h-17A3.5 3.5 0 0 1 4 22.5Z"
            fill="currentColor"
          />
          <path
            d="M4 13.5h24v9A3.5 3.5 0 0 1 24.5 26h-17A3.5 3.5 0 0 1 4 22.5Z"
            fill="#fff"
            fill-opacity="0.17"
          />
        </svg>
      </Show>
    </span>
  );
}


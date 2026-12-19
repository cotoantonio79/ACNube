import { A, useNavigate } from "@solidjs/router";
import { Show } from "solid-js";

import { downloadUrl, type DriveItem } from "../api";
import { formatBytes, formatDate } from "../format";
import { FileIcon } from "./FileIcon";
import { Icon } from "./Icon";

interface ItemRowProps {
  item: DriveItem;
  onRename: (item: DriveItem) => void;
  onMove: (item: DriveItem) => void;
  onDelete: (item: DriveItem) => void;
}

export function ItemRow(props: ItemRowProps) {
  const navigate = useNavigate();
  const isFolder = () => props.item.kind === "folder";

  const handleDoubleClick = (event: MouseEvent) => {
    if (!isFolder()) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("button, a")) return;
    navigate(`/drive/${props.item.id}`);
  };

  return (
    <div class="file-row" role="row" onDblClick={handleDoubleClick}>
      <div class="file-icon-cell" role="cell">
        <FileIcon item={props.item} />
      </div>
      <div class="file-name-cell" role="cell">
        <Show
          when={isFolder()}
          fallback={
            <a
              class="item-name"
              href={downloadUrl(props.item.id)}
              download={props.item.name}
              title={`Descargar ${props.item.name}`}
            >
              {props.item.name}
            </a>
          }
        >
          <A class="item-name" href={`/drive/${props.item.id}`} title={`Abrir ${props.item.name}`}>
            {props.item.name}
          </A>
        </Show>
        <span class="item-mobile-meta">
          {formatDate(props.item.updated_at)} ·{" "}
          {isFolder() ? "Carpeta" : formatBytes(props.item.size_bytes)}
        </span>
      </div>
      <div class="file-meta-cell col-modified" role="cell">
        {formatDate(props.item.updated_at)}
      </div>
      <div class="file-meta-cell col-size" role="cell">
        {isFolder() ? "—" : formatBytes(props.item.size_bytes)}
      </div>
      <div class="file-actions-cell" role="cell">
        <button
          type="button"
          class="row-action"
          title="Renombrar"
          aria-label={`Renombrar ${props.item.name}`}
          onClick={() => props.onRename(props.item)}
        >
          <Icon name="pencil" size={18} />
        </button>
        <button
          type="button"
          class="row-action"
          title="Mover"
          aria-label={`Mover ${props.item.name}`}
          onClick={() => props.onMove(props.item)}
        >
          <Icon name="move" size={18} />
        </button>
        <button
          type="button"
          class="row-action row-action-danger"
          title="Eliminar"
          aria-label={`Eliminar ${props.item.name}`}
          onClick={() => props.onDelete(props.item)}
        >
          <Icon name="trash" size={18} />
        </button>
      </div>
    </div>
  );
}


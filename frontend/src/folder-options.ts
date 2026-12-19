import type { DriveItem, FolderSummary } from "./api";

export interface FolderOption {
  id: string;
  path: string;
  disabled: boolean;
  hint?: string;
}

export function buildFolderOptions(
  folders: FolderSummary[],
  moving: Pick<DriveItem, "id" | "kind" | "parent_id">,
): FolderOption[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));

  const pathOf = (folderId: string): string => {
    const names: string[] = [];
    const visited = new Set<string>();
    let current = byId.get(folderId);
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      names.unshift(current.name);
      current = current.parent_id ? byId.get(current.parent_id) : undefined;
    }
    return names.join(" / ");
  };

  // Una carpeta no puede terminar dentro de sí misma ni de una descendiente.
  const blocked = new Set<string>();
  if (moving.kind === "folder") {
    blocked.add(moving.id);
    let foundMore = true;
    while (foundMore) {
      foundMore = false;
      for (const folder of folders) {
        if (
          folder.parent_id &&
          blocked.has(folder.parent_id) &&
          !blocked.has(folder.id)
        ) {
          blocked.add(folder.id);
          foundMore = true;
        }
      }
    }
  }

  return folders
    .map((folder): FolderOption => {
      const isCurrentParent = moving.parent_id === folder.id;
      const isBlocked = blocked.has(folder.id);
      return {
        id: folder.id,
        path: pathOf(folder.id),
        disabled: isBlocked || isCurrentParent,
        hint: isBlocked
          ? "No puedes mover una carpeta dentro de sí misma"
          : isCurrentParent
            ? "Ubicación actual"
            : undefined,
      };
    })
    .sort((left, right) => left.path.localeCompare(right.path, "es"));
}


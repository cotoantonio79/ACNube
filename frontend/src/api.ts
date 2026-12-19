export interface User {
  id: string;
  email: string;
  display_name: string;
  quota_bytes: number;
  used_bytes: number;
  created_at: string;
}

export type ItemKind = "folder" | "file";

export interface DriveItem {
  id: string;
  parent_id: string | null;
  kind: ItemKind;
  name: string;
  mime_type: string | null;
  size_bytes: number;
  created_at: string;
  updated_at: string;
}

export interface Breadcrumb {
  id: string;
  name: string;
}

export interface StorageInfo {
  used_bytes: number;
  quota_bytes: number;
}

export interface DriveResponse {
  folder: DriveItem;
  breadcrumbs: Breadcrumb[];
  items: DriveItem[];
  storage: StorageInfo;
}

export interface FolderSummary {
  id: string;
  parent_id: string | null;
  name: string;
}

export interface UserResponse {
  user: User;
}

export interface ItemResponse {
  item: DriveItem;
}

export interface FoldersResponse {
  folders: FolderSummary[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Ocurrió un error inesperado. Inténtalo de nuevo.";
}

interface RequestOptions {
  method?: string;
  json?: unknown;
  body?: BodyInit;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers();
  let body = options.body;
  if (options.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.json);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body,
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(
      0,
      "network_error",
      "No se pudo conectar con el servidor. Comprueba que ACNube esté iniciado.",
    );
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const envelope = payload as {
      error?: { code?: string; message?: string };
    } | null;
    throw new ApiError(
      response.status,
      envelope?.error?.code ?? "unknown_error",
      envelope?.error?.message ?? "No se pudo completar la operación.",
    );
  }
  if (payload === null) {
    throw new ApiError(
      response.status,
      "invalid_response",
      "El servidor devolvió una respuesta inesperada.",
    );
  }
  return payload as T;
}

export function downloadUrl(fileId: string): string {
  return `/api/files/${encodeURIComponent(fileId)}/download`;
}

function uploadError(xhr: XMLHttpRequest): ApiError {
  try {
    const payload = JSON.parse(xhr.responseText) as {
      error?: { code?: string; message?: string };
    };
    if (payload.error?.message) {
      return new ApiError(
        xhr.status,
        payload.error.code ?? "upload_failed",
        payload.error.message,
      );
    }
  } catch {
    // La respuesta no era JSON; se usa el mensaje genérico de abajo.
  }
  return new ApiError(xhr.status, "upload_failed", "No se pudo subir el archivo.");
}

export function uploadFile(
  file: File,
  folderId: string | undefined,
  onProgress: (percent: number) => void,
): Promise<ItemResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const query = folderId ? `?folder_id=${encodeURIComponent(folderId)}` : "";
    xhr.open("POST", `/api/files${query}`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        // El 100 % se reserva para cuando el servidor confirma la subida.
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as ItemResponse);
        } catch {
          reject(
            new ApiError(
              xhr.status,
              "invalid_response",
              "El servidor devolvió una respuesta inesperada.",
            ),
          );
        }
      } else {
        reject(uploadError(xhr));
      }
    };
    xhr.onerror = () => {
      reject(
        new ApiError(
          0,
          "network_error",
          "No se pudo conectar con el servidor durante la subida.",
        ),
      );
    };
    xhr.onabort = () => {
      reject(new ApiError(0, "upload_aborted", "La subida fue cancelada."));
    };

    const form = new FormData();
    form.append("file", file, file.name);
    xhr.send(form);
  });
}

export const api = {
  register(input: {
    email: string;
    display_name: string;
    password: string;
  }): Promise<UserResponse> {
    return request("/api/auth/register", { method: "POST", json: input });
  },

  login(input: { email: string; password: string }): Promise<UserResponse> {
    return request("/api/auth/login", { method: "POST", json: input });
  },

  logout(): Promise<void> {
    return request("/api/auth/logout", { method: "POST", json: {} });
  },

  me(): Promise<UserResponse> {
    return request("/api/auth/me");
  },

  getDrive(folderId?: string): Promise<DriveResponse> {
    const query = folderId ? `?folder_id=${encodeURIComponent(folderId)}` : "";
    return request(`/api/drive${query}`);
  },

  getFolders(): Promise<FoldersResponse> {
    return request("/api/folders");
  },

  createFolder(name: string, parentId?: string): Promise<ItemResponse> {
    return request("/api/folders", {
      method: "POST",
      json: parentId ? { name, parent_id: parentId } : { name },
    });
  },

  renameItem(itemId: string, name: string): Promise<ItemResponse> {
    return request(`/api/items/${encodeURIComponent(itemId)}`, {
      method: "PATCH",
      json: { name },
    });
  },

  moveItem(itemId: string, parentId: string): Promise<ItemResponse> {
    return request(`/api/items/${encodeURIComponent(itemId)}`, {
      method: "PATCH",
      json: { parent_id: parentId },
    });
  },

  deleteItem(itemId: string): Promise<void> {
    return request(`/api/items/${encodeURIComponent(itemId)}`, {
      method: "DELETE",
    });
  },
};


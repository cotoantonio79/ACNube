import { describe, expect, test } from "bun:test";

import type { FolderSummary } from "../src/api";
import { buildFolderOptions } from "../src/folder-options";

const folders: FolderSummary[] = [
  { id: "root", parent_id: null, name: "Mi ACNube" },
  { id: "docs", parent_id: "root", name: "Documentos" },
  { id: "projects", parent_id: "docs", name: "Proyectos" },
  { id: "photos", parent_id: "root", name: "Fotos" },
];

describe("buildFolderOptions", () => {
  test("crea rutas legibles y ordenadas", () => {
    const options = buildFolderOptions(folders, {
      id: "file-1",
      kind: "file",
      parent_id: "root",
    });
    expect(options.map((option) => option.path)).toEqual([
      "Mi ACNube",
      "Mi ACNube / Documentos",
      "Mi ACNube / Documentos / Proyectos",
      "Mi ACNube / Fotos",
    ]);
    expect(options.find((option) => option.id === "root")?.disabled).toBe(true);
    expect(options.find((option) => option.id === "photos")?.disabled).toBe(false);
  });

  test("bloquea la propia carpeta y todas sus descendientes", () => {
    const options = buildFolderOptions(folders, {
      id: "docs",
      kind: "folder",
      parent_id: "root",
    });
    expect(options.find((option) => option.id === "docs")?.disabled).toBe(true);
    expect(options.find((option) => option.id === "projects")?.disabled).toBe(true);
    expect(options.find((option) => option.id === "photos")?.disabled).toBe(false);
    expect(options.find((option) => option.id === "photos")?.hint).toBeUndefined();
  });
});

import { describe, expect, test } from "bun:test";

import { clampPercent, formatBytes, initials, itemsSummary } from "../src/format";

describe("formatBytes", () => {
  test("muestra ceros y bytes sin decimales", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
  });

  test("usa unidades binarias y separador decimal español", () => {
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(5 * 1024 ** 3)).toBe("5 GB");
  });
});

describe("clampPercent", () => {
  test("limita el porcentaje entre 0 y 100", () => {
    expect(clampPercent(0, 100)).toBe(0);
    expect(clampPercent(50, 100)).toBe(50);
    expect(clampPercent(150, 100)).toBe(100);
    expect(clampPercent(10, 0)).toBe(0);
  });
});

describe("initials", () => {
  test("toma como máximo las dos primeras iniciales", () => {
    expect(initials("Ana Pérez")).toBe("AP");
    expect(initials("  aaron  ")).toBe("A");
    expect(initials("")).toBe("A");
  });
});

describe("itemsSummary", () => {
  test("concuerda con el número de elementos", () => {
    expect(itemsSummary(0)).toBe("Sin archivos por ahora");
    expect(itemsSummary(1)).toBe("1 elemento");
    expect(itemsSummary(4)).toBe("4 elementos");
  });
});


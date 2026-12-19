const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const unitIndex = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    BYTE_UNITS.length - 1,
  );
  const value = bytes / 1024 ** unitIndex;
  if (unitIndex === 0) return `${Math.round(value)} B`;

  const maximumFractionDigits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  const formatted = new Intl.NumberFormat("es-ES", {
    maximumFractionDigits,
  }).format(value);
  return `${formatted} ${BYTE_UNITS[unitIndex]}`;
}

export function formatDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function clampPercent(usedBytes: number, quotaBytes: number): number {
  if (!Number.isFinite(usedBytes) || !Number.isFinite(quotaBytes) || quotaBytes <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, (usedBytes / quotaBytes) * 100));
}

export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "A";
  return words
    .slice(0, 2)
    .map((word) => word.charAt(0).toLocaleUpperCase("es-ES"))
    .join("");
}

export function itemsSummary(count: number): string {
  if (count === 0) return "Sin archivos por ahora";
  return count === 1 ? "1 elemento" : `${count} elementos`;
}


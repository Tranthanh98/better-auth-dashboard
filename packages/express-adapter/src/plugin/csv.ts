export const MAX_EXPORT_ROWS = 10_000;

/** Tests may lower `maxRows` to check truncation without creating 10,000 rows. */
export const exportLimits = { maxRows: MAX_EXPORT_ROWS };

export function toCsvCell(value: unknown) {
  const text =
    value instanceof Date
      ? value.toISOString()
      : value !== null && typeof value === "object"
        ? JSON.stringify(value)
        : String(value ?? "");
  // Spreadsheets run text that starts with these characters as a formula.
  const isRisky = typeof value !== "number" && /^[=+\-@\t\r]/.test(text);
  const safe = isRisky ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function toCsvHeader(name: string) {
  return /[",\r\n]|^[=+\-@\t\r]/.test(name) ? toCsvCell(name) : name;
}

export function toCsv(columns: readonly string[], rows: unknown[][]) {
  return [columns.map(toCsvHeader), ...rows.map((row) => row.map(toCsvCell))]
    .map((row) => row.join(","))
    .join("\r\n");
}

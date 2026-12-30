export function downloadCsv(csv: string, prefix: string) {
  // Excel needs the byte order mark to read UTF-8.
  const blob = new Blob(["\ufeff", csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

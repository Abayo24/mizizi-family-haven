/**
 * Serialize rows to RFC 4180 CSV. Cells that a spreadsheet would treat as a formula
 * (=, +, -, @, tab, carriage return) are prefixed with a quote to prevent CSV injection.
 */
export function toCsv<T extends Record<string, string | number | null | undefined>>(
  rows: T[],
  columns: [keyof T & string, string][],
): string {
  const escape = (value: string | number | null | undefined) => {
    let text = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = columns.map(([, label]) => escape(label)).join(",");
  const body = rows.map((row) => columns.map(([key]) => escape(row[key])).join(","));
  return [header, ...body].join("\r\n") + "\r\n";
}

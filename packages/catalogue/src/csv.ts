// Parse quoted fields, escaped quotes and CRLF/LF records without coercing source values.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let position = 0;
  const field = /"(?:[^"]|"")*"|[^",\r\n]*/y;
  while (position < text.length) {
    field.lastIndex = position;
    const match = field.exec(text);
    if (!match || match.index !== position) throw new Error("malformed CSV field");
    const value = match[0];
    row.push(value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"') : value);
    position = field.lastIndex;
    if (text[position] === ",") {
      position++;
      if (position === text.length) row.push("");
      continue;
    }
    if (position < text.length) {
      if (text.startsWith("\r\n", position)) position += 2;
      else if (text[position] === "\n") position++;
      else throw new Error("malformed CSV separator");
    }
    rows.push(row);
    row = [];
  }
  if (row.length) rows.push(row);
  return rows;
}

function sameCell(cell: string | undefined, source: unknown): boolean {
  if (typeof source === "number") {
    // The widest validated source precision is seven coordinate decimals.
    // Compare decimal text so a CSV value cannot round to the same binary number.
    const canonical = (value: string) => value.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
    return (
      cell !== undefined &&
      /^-?\d+(?:\.\d+)?$/.test(cell) &&
      canonical(cell) === canonical(source.toFixed(7))
    );
  }
  if (typeof source === "boolean") return cell === (source ? "True" : "False");
  if (Array.isArray(source)) return cell === source.join(";");
  return cell === source;
}

export function assertCsvParity(
  member: string,
  csv: string,
  columns: readonly string[],
  records: readonly Record<string, unknown>[],
) {
  const [header, ...rows] = parseCsv(csv);
  if (header?.length !== columns.length || !columns.every((key, i) => header[i] === key)) {
    throw new Error(`${member}: unexpected CSV header`);
  }
  if (rows.length !== records.length) throw new Error(`${member}: CSV row count differs from JSON`);
  for (const [index, source] of records.entries()) {
    const row = rows[index];
    if (!row || row.length !== columns.length)
      throw new Error(`${member}: row ${index + 2} has incorrect column count`);
    for (const [column, key] of columns.entries()) {
      if (!sameCell(row[column], source[key])) {
        throw new Error(`${member}: row ${index + 2}, ${key} differs from JSON (ID ${source.id})`);
      }
    }
  }
}

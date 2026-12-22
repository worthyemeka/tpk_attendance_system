import { readTeacherSession } from "./session";
import { teacherCampusName } from "./teacher-campuses";

export const reportCampus = () => teacherCampusName(readTeacherSession()?.campusCode);
export function reportFilename(file: string, campus = reportCampus()) {
  return campus.replace(/\s+/g, "-") + "-" + file.replace(/^tpk-/i, "").replace(/[\\/:*?"<>|]/g, "-");
}

type Cell = string | number | null | undefined;
function field(value: Cell) {
  const text = String(value ?? "").replace(/\r\n?|\n/g, "\r\n");
  // Keep user-entered spreadsheet formulas inert.
  const guard = typeof value === "string" && /^(?:[\t\r\n]|\s*[=+@-])/.test(text);
  return '"' + (guard ? "'" : "") + text.replaceAll('"', '""') + '"';
}
export function csvText(headers: string[], rows: Cell[][], campus = reportCampus()) {
  const output = [["Campus", ...headers], ...rows.map(row => [campus, ...headers.map((_, i) => row[i])])];
  return "\uFEFF" + output.map(row => row.map(field).join(",")).join("\r\n") + "\r\n";
}
export function downloadCsv(file: string, headers: string[], rows: Cell[][]) {
  const blob = new Blob([csvText(headers, rows)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = reportFilename(file);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

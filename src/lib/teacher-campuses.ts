// These codes link existing staff accounts and attendance to their campus.
export const teacherCampuses = {
  "PETRA-LEKKI": "TPK Global",
  "PETRA-MABUSHI": "TPK Abuja",
} as const;

export const teacherCampusNames = Object.values(teacherCampuses);

export function teacherCampusName(code?: string | null) {
  return code && Object.hasOwn(teacherCampuses, code)
    ? teacherCampuses[code as keyof typeof teacherCampuses]
    : teacherCampuses["PETRA-MABUSHI"];
}

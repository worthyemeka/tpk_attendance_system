// These codes link existing staff accounts and attendance to their campus.
export const teacherCampuses = {
  "PETRA-LEKKI": "TPK Lekki",
  "PETRA-MABUSHI": "TPK Abuja",
} as const;

// Public teacher branding is independent of the campus selected at registration.
export const teacherBrand = "TPK Global";

export function teacherCampusName(code?: string | null) {
  return code && Object.hasOwn(teacherCampuses, code)
    ? teacherCampuses[code as keyof typeof teacherCampuses]
    : teacherCampuses["PETRA-MABUSHI"];
}

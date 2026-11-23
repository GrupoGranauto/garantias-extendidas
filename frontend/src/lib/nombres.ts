/** Nombres para la pantalla de los códigos que vienen de la base. */

const CAMPANA: Record<string, string> = {
  "48H": "48 horas",
  "5M": "5 meses",
  "12M_NURTURING": "12 meses",
  "28M": "28 meses",
};

/** 48H → «48 horas», 12M_NURTURING → «12 meses»; lo desconocido se deja legible. */
export function nombreCampana(codigo: string | null | undefined): string {
  if (!codigo) return "";
  return CAMPANA[codigo] ?? codigo.replace(/_/g, " ");
}

const IDIOMA: Record<string, string> = {
  es_MX: "Español (México)",
  es: "Español",
  en_US: "Inglés (EE. UU.)",
  en: "Inglés",
};

export function nombreIdioma(codigo: string | null | undefined): string {
  if (!codigo) return "";
  return IDIOMA[codigo] ?? codigo;
}

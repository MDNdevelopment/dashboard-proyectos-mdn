// Utilidades de correo compartidas entre la ficha del cliente, Reuniones y el MCP.

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/

export function normalizeEmail(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

export function isValidEmail(value) {
  return EMAIL_RE.test(normalizeEmail(value))
}

/** Separa un texto pegado/escrito ("a@x.com, b@y.com; c@z.com") en correos normalizados. */
export function parseEmailList(text) {
  return String(text ?? '')
    .split(/[\s,;]+/)
    .map(normalizeEmail)
    .filter(Boolean)
}

/** Normaliza, quita vacíos y duplicados conservando el orden. */
export function uniqueEmails(list) {
  return [...new Set((list ?? []).map(normalizeEmail).filter(Boolean))]
}

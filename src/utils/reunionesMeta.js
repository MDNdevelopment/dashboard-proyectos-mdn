/**
 * Meta de reuniones del período: 1 por cada marca de la línea, descontando las que
 * se justificaron como "No aplica" en ese mes (reuniones.justificativos). Cada marca
 * aporta como máximo 1 reunión al conteo (ver countMeetingsHeldForLine en meetingsApi.js).
 *
 * @param {Array} clients - Marcas de la línea en el período (roster de reuniones).
 * @param {object} justificativos - { [clienteId]: 'no_aplica' | 'reprogramado_cliente' | 'no_cumplio' }
 * @returns {number}
 */
export function computeReunionesMeta(clients = [], justificativos = {}) {
  return clients.filter((c) => justificativos?.[c.id] !== 'no_aplica').length
}

/**
 * Marcas que aún no tienen reunión realizada en el período y sí eran exigibles: excluye
 * tanto a las que ya tuvieron reunión como a las justificadas "No aplica" (estas últimas
 * ya se descuentan de la Meta vía computeReunionesMeta, así que tampoco deben contar aquí
 * como pendientes).
 *
 * @param {Array} clients - Marcas de la línea en el período (roster de reuniones).
 * @param {Array} heldClientIds - Ids de marcas con reunión realizada en el período.
 * @param {object} justificativos - { [clienteId]: 'no_aplica' | 'reprogramado_cliente' | 'no_cumplio' }
 * @returns {number}
 */
export function countMarcasSinReunion(clients = [], heldClientIds = [], justificativos = {}) {
  const held = new Set(heldClientIds)
  return clients.filter((c) => !held.has(c.id) && justificativos?.[c.id] !== 'no_aplica').length
}

/** Días sin reunión realizada a partir de los cuales una marca se considera crítica. */
export const STALE_MEETING_DAYS = 20

/** Ids de marca de una reunión: el arreglo `client_ids`, o el escalar en reuniones viejas. */
function meetingClientIds(m) {
  if (m.client_ids?.length) return m.client_ids
  return m.client_id ? [m.client_id] : []
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Marcas con más de `threshold` días sin una reunión realizada (o que nunca tuvieron una).
 * Solo cuenta `status = 'realizada'`: una programada que nadie marcó no reinicia el contador.
 * `hasUpcoming` señala las que ya tienen una reunión programada a futuro (siguen siendo
 * críticas, pero ya están en camino).
 *
 * Orden: primero las que nunca se reunieron, luego de más a menos días, y por nombre.
 *
 * @param {Array} clients  - metric_clients activas
 * @param {Array} meetings - reuniones de la empresa (todas las fechas)
 * @param {Date}  now
 * @param {number} threshold
 * @returns {Array<{ client: object, lastHeldAt: Date|null, days: number|null, hasUpcoming: boolean }>}
 */
export function staleMeetingClients(
  clients = [],
  meetings = [],
  now = new Date(),
  threshold = STALE_MEETING_DAYS,
) {
  const lastHeld = new Map()
  const upcoming = new Set()
  for (const m of meetings) {
    const at = new Date(m.starts_at)
    for (const id of meetingClientIds(m)) {
      if (m.status === 'realizada' && at <= now) {
        if (!lastHeld.has(id) || lastHeld.get(id) < at) lastHeld.set(id, at)
      } else if (m.status === 'programada' && at > now) {
        upcoming.add(id)
      }
    }
  }

  return clients
    .map((client) => {
      const lastHeldAt = lastHeld.get(client.id) ?? null
      const days = lastHeldAt ? Math.floor((now - lastHeldAt) / DAY_MS) : null
      return { client, lastHeldAt, days, hasUpcoming: upcoming.has(client.id) }
    })
    .filter((r) => r.days === null || r.days > threshold)
    .sort((a, b) => {
      const da = a.days ?? Infinity
      const db = b.days ?? Infinity
      if (da !== db) return db - da
      return (a.client.name ?? '').localeCompare(b.client.name ?? '', 'es')
    })
}

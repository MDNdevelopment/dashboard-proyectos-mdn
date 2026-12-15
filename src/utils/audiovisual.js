/**
 * Lógica pura del módulo «Tareas Fijas» (Gestión de Tareas → Tareas Fijas,
 * sub-sección Audiovisual). Todas las funciones son puras y testeables: no
 * tocan Supabase ni el DOM.
 *
 * Flujo de una pauta: 'solicitada' (jefa arma el brief y lo envía) →
 * 'programada' (coordinadora agenda fecha/recurso/asistentes) → 'realizada'
 * (se capturan piezas) | 'declinada' (no se agenda).
 */

import { cnpPieceCount, cnpPiecesDelivered } from '../components/cnp/constants'
import { isClosed } from '../components/tareas/constants'
import { clientIdsOf } from './rowClients'
import { PIEZAS_FIN_DE_MES_START } from '../components/metricas/constants'

export const FORMAT_KEYS = ['V', 'R', 'F']

export const FORMAT_LABELS = {
  V: 'Video de marca',
  R: 'Reel',
  F: 'Foto',
}

export const FORMAT_ICONS = {
  V: '🎬',
  R: '🎞️',
  F: '📷',
}

/**
 * Agrupación de formatos para el panel de rendimiento (AvAnalytics): Video y Reel se ven
 * como "audiovisual" (misma disciplina de grabación/edición), Foto aparte — así 40 fotos
 * nunca se suman con 3 videos en un mismo número.
 */
export const FORMAT_GROUPS = { av: ['V', 'R'], foto: ['F'] }

export const FORMAT_GROUP_LABELS = { av: 'Video/Reel', foto: 'Foto' }

/** 'V'|'R' → 'av', 'F' → 'foto', cualquier otro código o null → null. */
export function formatGroupOf(code) {
  if (FORMAT_GROUPS.av.includes(code)) return 'av'
  if (FORMAT_GROUPS.foto.includes(code)) return 'foto'
  return null
}

export const LIFECYCLE_LABELS = {
  solicitada: 'Solicitada',
  programada: 'Programada',
  realizada: 'Realizada',
  declinada: 'Declinada',
}

export const GRILLA_STATUS_LABELS = {
  lista: 'A tiempo',
  pendiente: 'Pendiente',
  incumple: 'Incumple',
}

/**
 * Estados de un video dentro de un lote de edición (`av_pauta_videos`). `PIEZA_STATUS_META`
 * sigue el contrato de StatusPill (common/StatusPill.jsx): clases Tailwind LITERALES, nunca
 * armadas en runtime (el JIT no las generaría). Solo `listo` cuenta para `listas` del lote
 * (lo mantiene el trigger `av_pauta_videos_sync_listas`).
 */
export const PIEZA_STATUS_LABELS = {
  pendiente: 'Pendiente',
  en_edicion: 'En edición',
  espera_aprobacion: 'Espera de aprobación',
  listo: 'Listo',
  cancelado: 'Cancelado',
}

export const PIEZA_STATUS_META = {
  pendiente: {
    label: 'Pendiente',
    bg: 'bg-[#fdf4de]',
    text: 'text-[#9a7400]',
    dot: 'bg-[#e0b23d]',
  },
  en_edicion: {
    label: 'En edición',
    bg: 'bg-[#e6f0ff]',
    text: 'text-[#2563eb]',
    dot: 'bg-[#2563eb]',
  },
  espera_aprobacion: {
    label: 'Espera de aprobación',
    bg: 'bg-[#f3e8ff]',
    text: 'text-[#7c3aed]',
    dot: 'bg-[#7c3aed]',
  },
  listo: { label: 'Listo', bg: 'bg-[#e9f7ec]', text: 'text-[#1f8a43]', dot: 'bg-[#1f8a43]' },
  cancelado: { label: 'Cancelado', bg: 'bg-[#f2f0ea]', text: 'text-[#888]', dot: 'bg-[#999]' },
}

export const PIEZA_STATUS_ORDER = [
  'pendiente',
  'en_edicion',
  'espera_aprobacion',
  'listo',
  'cancelado',
]

/** Videos de un lote ordenados por `position` (la lista llega sin garantía de orden). */
export function videosDeLote(videos, piezaId) {
  return (videos ?? [])
    .filter((v) => v.pieza_id === piezaId)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
}

/** Conteo de videos por estado, solo con los estados que tienen al menos uno. */
export function conteoEstadosVideos(videos) {
  const counts = {}
  ;(videos ?? []).forEach((v) => {
    counts[v.status] = (counts[v.status] ?? 0) + 1
  })
  return counts
}

const RESUMEN_VIDEO = {
  listo: ['listo', 'listos'],
  espera_aprobacion: ['en espera de aprobación', 'en espera de aprobación'],
  en_edicion: ['en edición', 'en edición'],
  pendiente: ['pendiente', 'pendientes'],
  cancelado: ['cancelado', 'cancelados'],
}

/**
 * Resumen corto de un lote, p. ej. "4 listos · 1 en espera de aprobación · 1 pendiente".
 * Va de lo más cercano a terminar a lo menos; cadena vacía sin videos.
 */
export function resumenEstadosVideos(videos) {
  const counts = conteoEstadosVideos(videos)
  return Object.keys(RESUMEN_VIDEO)
    .filter((s) => counts[s])
    .map((s) => `${counts[s]} ${RESUMEN_VIDEO[s][counts[s] === 1 ? 0 : 1]}`)
    .join(' · ')
}

/** Siguiente estado al avanzar un video con un toque (Mi trabajo). `listo`/`cancelado` no avanzan. */
export function siguienteEstadoVideo(status) {
  const flujo = {
    pendiente: 'en_edicion',
    en_edicion: 'espera_aprobacion',
    espera_aprobacion: 'listo',
  }
  return flujo[status] ?? null
}

const DAYNAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const MON3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// ─── Fechas ─────────────────────────────────────────────────────────────────

/** Parsea 'YYYY-MM-DD' a Date local (evita el desfase de un día de `new Date(str)` en UTC). */
export function parseISODate(value) {
  if (!value) return null
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d)
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

const pad = (n) => String(n).padStart(2, '0')

/** Formatea una hora 'HH:MM[:SS]' (formato Postgres `time`) a 12h con A.M./P.M. */
export function formatTime12(value) {
  if (!value) return ''
  const [hStr, mStr] = value.split(':')
  let h = Number(hStr)
  const m = Number(mStr)
  const ap = h < 12 ? 'A.M.' : 'P.M.'
  h = h % 12
  if (h === 0) h = 12
  return `${pad(h)}:${pad(m)} ${ap}`
}

/**
 * 'Salida 08:00 A.M. · Pauta 09:00 A.M.' (solo las horas que existan; '' si no hay ninguna).
 * `llegada` es la hora de pauta: a la que debe llegar el equipo al lugar.
 */
export function horasPautaLabel(pauta) {
  return [
    pauta?.salida && `Salida ${formatTime12(pauta.salida)}`,
    pauta?.llegada && `Pauta ${formatTime12(pauta.llegada)}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** 'jue 17 jul' */
export function formatDayShort(dateStr) {
  const d = parseISODate(dateStr)
  if (!d) return '—'
  return `${d.getDate()} ${MON3[d.getMonth()]}`
}

// ─── Estado de la grilla (entrega de la pauta) ─────────────────────────────

/**
 * Estado de entrega de la grilla de una pauta: 'lista' (entregada a tiempo),
 * 'pendiente' (aún no vence), 'incumple' (venció sin grilla, o se entregó tarde).
 * Tope: la grilla debe entregarse hasta dos días antes de la fecha de la pauta.
 * @param {{pauta_date: string|null, grilla_delivered_at: string|null}} pauta
 * @param {Date} today
 */
export function grillaStatus(pauta, today = new Date()) {
  if (!pauta.pauta_date) return 'pendiente'
  const pautaDate = parseISODate(pauta.pauta_date)
  const deadline = new Date(pautaDate)
  deadline.setDate(pautaDate.getDate() - 2)

  if (pauta.grilla_delivered_at) {
    const delivered = parseISODate(pauta.grilla_delivered_at)
    return delivered <= deadline ? 'lista' : 'incumple'
  }
  return pautaDate < startOfDay(today) ? 'incumple' : 'pendiente'
}

/**
 * Próximo cierre de agenda: la agenda de la semana siguiente se arma el jueves,
 * máximo el viernes 05:00pm. Si hoy ya es jueves, el cierre es hoy.
 * @param {Date} today
 * @returns {{ deadline: Date, weekStart: Date, weekEnd: Date }}
 */
export function nextAgendaDeadline(today = new Date()) {
  const deadline = startOfDay(today)
  while (deadline.getDay() !== 4) deadline.setDate(deadline.getDate() + 1)
  const weekStart = new Date(deadline)
  weekStart.setDate(deadline.getDate() + 4) // lunes de la semana siguiente
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekStart.getDate() + 6)
  return { deadline, weekStart, weekEnd }
}

// ─── Formatos y recursos ────────────────────────────────────────────────────

/** 'V/R' — códigos de formato de una pauta, en el orden fijo V/R/F. */
export function formatCodes(pauta) {
  return FORMAT_KEYS.filter((k) => (pauta.formats ?? []).includes(k)).join('/')
}

/**
 * Nombre a mostrar del recurso que graba/edita una pauta: el empleado asignado
 * (resuelto vía `usersById`) o el texto libre de tercero (`*_other`).
 * @param {object} pauta
 * @param {'graba'|'edita'} which
 * @param {Map<string,object>} usersById  user_id -> { first_name, last_name }
 */
export function resourceName(pauta, which, usersById) {
  const userId = which === 'graba' ? pauta.graba_user_id : pauta.edita_user_id
  const other = which === 'graba' ? pauta.graba_other : pauta.edita_other
  if (userId) {
    const u = usersById?.get(userId)
    const name = u ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() : ''
    return name || null
  }
  return other || null
}

/**
 * Nombres a mostrar de los recursos (empleados de Audiovisual) asignados a grabar fotos
 * y video de una pauta (`recurso_ids` — array, a diferencia de `edita_user_id` que sigue
 * siendo una sola persona). Sin fallback de texto libre para terceros (a diferencia de
 * `resourceName`): `recurso_ids` solo contiene user_ids de empleados.
 * @param {object} pauta
 * @param {Map<string,object>} usersById  user_id -> { first_name, last_name }
 * @returns {string[]}
 */
export function resourceNames(pauta, usersById) {
  return (pauta.recurso_ids ?? [])
    .map((id) => usersById?.get(id))
    .filter(Boolean)
    .map((u) => `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim())
    .filter(Boolean)
}

/**
 * Determina si `userId` puede gestionar los recursos y la lista de piezas de una pauta:
 * quien coordina (admin o Lizdania, vía `audiovisual.coordina`), quien tenga la capability
 * configurable `audiovisual.pautas.gestion` (Empresa > Accesos), el recurso que grabó esa
 * pauta (`recurso_ids`), o la jefa de la línea a la que pertenece la pauta
 * (`metric_line_members.is_lead`). Reemplaza el booleano global que antes abría la edición
 * a todo el depto Audiovisual — ver commit 19e5bbc.
 *
 * El caso de la jefa es por ALCANCE, no por persona: cualquier jefa sobre las pautas de su
 * línea y solo de su línea, algo que una capability no puede expresar (el evaluador de
 * `module_permissions` solo mira el perfil del usuario, nunca la pauta). Las pautas sin
 * `line_id` (cuentas sin línea, agrupadas como "Independientes") no tienen jefa y quedan
 * fuera a propósito. Espejo en BD: policies de `av_pauta_piezas` +
 * `prevent_av_pautas_recurso_escalation`, vía `user_leads_line`
 * (20260930000000_av_pautas_jefa_de_linea.sql).
 * @param {object} params
 * @param {boolean} params.canCoordinate  — resultado de `can('audiovisual.coordina')`
 * @param {boolean} [params.canGestionPautas]  — resultado de `can('audiovisual.pautas.gestion')`
 * @param {string|null|undefined} params.userId  — user_id del usuario actual
 * @param {object|null|undefined} params.pauta
 * @param {string[]} [params.leadLineIds]  — ids de las líneas que `userId` lidera
 * @returns {boolean}
 */
export function canEditPiezasForPauta({
  canCoordinate,
  canGestionPautas,
  userId,
  pauta,
  leadLineIds,
}) {
  if (canCoordinate || canGestionPautas) return true
  if (!userId || !pauta) return false
  if ((pauta.recurso_ids ?? []).includes(userId)) return true
  return Boolean(pauta.line_id) && (leadLineIds ?? []).includes(pauta.line_id)
}

/**
 * Ids de las líneas que `userId` lidera (`lead_user_id`, derivado de
 * `metric_line_members.is_lead` por `loadLines`) — la entrada de `leadLineIds` en
 * `canEditPiezasForPauta`. Se calcula sobre las líneas que ya tiene cargadas la vista, sin
 * una query extra: quien no ve todas las líneas recibe únicamente la suya, y quien las ve
 * todas recibe solo aquellas donde efectivamente figura como jefa.
 * @param {Array} lines  — líneas con `{ id, lead_user_id }`
 * @param {string|null|undefined} userId
 * @returns {string[]}
 */
export function leadLineIdsFor(lines, userId) {
  if (!userId) return []
  return (lines ?? []).filter((l) => l?.lead_user_id === userId).map((l) => l.id)
}

/**
 * Determina si `userId` puede accionar el checklist de UN editor concreto dentro de una
 * pauta: además de quien ya puede editar toda la pauta (`canEditPiezas` — coordina o el
 * recurso/grabador de la pauta), el propio editor asignado a ese bloque (`editor_user_id`)
 * puede marcar el estado de sus piezas, aunque no sea el recurso que grabó la pauta. Antes
 * el gate único `canEditPiezasForPauta` dejaba a un editor sin `recurso_ids` en modo solo
 * lectura sobre sus propias piezas (caso: grabadora/editora sin acceso a marcar estado).
 * @param {object} params
 * @param {boolean} params.canEditPiezas — ya resuelto por canEditPiezasForPauta
 * @param {string|null|undefined} params.userId
 * @param {string|null|undefined} params.editorId — editor_user_id del bloque/pieza
 * @returns {boolean}
 */
export function canActOnEditorGroup({ canEditPiezas, userId, editorId }) {
  if (canEditPiezas) return true
  return Boolean(userId) && Boolean(editorId) && userId === editorId
}

/**
 * Nombres únicos de los editores asignados a las piezas de una pauta (`editor_user_id`,
 * empleados o recursos externos con rol `edicion`) — complemento de `resourceNames`, que
 * solo resuelve quién graba (`recurso_ids`). Usa `piezasByEditor` para agrupar y descarta
 * la clave `null` (piezas sin editor asignado).
 * @param {Array} piezas — piezas de UNA pauta
 * @param {Map<string,object>} usersById  user_id -> { first_name, last_name }
 * @returns {string[]}
 */
export function editorNames(piezas, usersById) {
  const names = [...piezasByEditor(piezas).keys()]
    .filter(Boolean)
    .map((id) => usersById?.get(id))
    .filter(Boolean)
    .map((u) => `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim())
    .filter(Boolean)
  return [...new Set(names)]
}

/**
 * Etiqueta a mostrar de un `editor_user_id`: distingue "nadie asignado" de "asignado a
 * alguien que ya no resuelve" — antes ambos casos se pintaban igual como "Sin asignar" y
 * era imposible saber si el bloque tenía dueño o no.
 * @param {string|null|undefined} editorId
 * @param {Map<string,object>} usersById
 */
export function editorLabel(editorId, usersById) {
  if (!editorId) return 'Sin asignar'
  const u = usersById?.get(editorId)
  if (!u) return isExternalId(editorId) ? 'Editor no disponible (externo)' : 'Editor no disponible'
  return `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || 'Editor no disponible'
}

/**
 * Nombre a mostrar de quien solicitó/creó la pauta (`created_by`), resuelto vía
 * `usersById`. A diferencia de `resourceName`, no tiene fallback de texto libre:
 * `created_by` siempre es un user_id o null (pauta creada antes de este campo, o
 * borrador local aún no guardado).
 * @param {object} pauta
 * @param {Map<string,object>} usersById  user_id -> { first_name, last_name }
 */
export function requesterName(pauta, usersById) {
  const u = usersById?.get(pauta.created_by)
  if (!u) return null
  return `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || null
}

// ─── Recursos externos (grabación/edición/ads, no son empleados) ──────────

/** Prefijo que distingue un id de recurso externo de un `user_id` real de empleado. */
export const EXTERNAL_PREFIX = 'ext:'

/** true si `id` corresponde a un recurso externo (`ext:<uuid>`), no a un empleado. */
export function isExternalId(id) {
  return typeof id === 'string' && id.startsWith(EXTERNAL_PREFIX)
}

/**
 * Da forma de "pseudo-usuario" a un recurso externo (fila de `external_resources`) para
 * poder inyectarlo en las mismas listas/`usersById` que usan `AttendeePicker`,
 * `resourceNames`, `piezasByEditor`, etc. — así esos helpers no necesitan una rama
 * "es externo" propia: solo ven otro objeto con `user_id`/`first_name`/`last_name`.
 * El `user_id` se prefija con `EXTERNAL_PREFIX` para no poder colisionar nunca con un
 * uuid real de `users`.
 * @param {{id:string, full_name:string, roles:string[], deleted_at:string|null}} resource
 */
export function externalAsUser(resource) {
  const name = (resource.full_name ?? '').trim()
  const [first, ...rest] = name.split(/\s+/)
  return {
    user_id: EXTERNAL_PREFIX + resource.id,
    first_name: first ?? '',
    last_name: rest.join(' '),
    avatar_url: null,
    is_external: true,
    roles: resource.roles ?? [],
    deleted_at: resource.deleted_at ?? null,
  }
}

/**
 * Recursos externos activos con un rol dado, ya en forma de pseudo-usuario — listos
 * para concatenar a `audiovisualUsers` antes de pasarlos a un `AttendeePicker`.
 * @param {Array} externalResources  filas crudas de `external_resources`
 * @param {'grabacion'|'edicion'|'ads'} role
 */
export function externalUsersForRole(externalResources, role) {
  return (externalResources ?? [])
    .filter((r) => !r.deleted_at && (r.roles ?? []).includes(role))
    .map(externalAsUser)
}

// ─── Disponibilidad de recursos (Agenda) ───────────────────────────────────

/** A partir de cuántas SALIDAS del mismo día se avisa que un recurso está sobrecargado. */
export const RESOURCE_DAILY_LIMIT = 3

/**
 * Duración que se ASUME para una pauta sin hora de llegada. No es un dato real: muchas
 * pautas se agendan sin cierre, así que para poder detectar choques probables se les
 * atribuye esta ventana. Al ser una suposición, un choque que dependa de ella nunca
 * bloquea — solo avisa (ver `resourceConflicts`).
 */
export const ASSUMED_DURATION_HOURS = 3

/**
 * Varias pautas pueden ser UNA MISMA SALIDA: una grabación que cubre varias cuentas de un
 * grupo (p. ej. "Grupo San Lucas") se registra como una pauta por cuenta — `av_pautas` tiene
 * un solo `client_id` — y todas comparten `sesion_id`. Para la disponibilidad de la persona
 * eso es una sola salida, así que la carga se cuenta por sesión y no por fila.
 *
 * Clave de la salida de una pauta: su sesión, o la pauta misma si no está agrupada.
 */
export function sesionKey(p) {
  return p?.sesion_id ?? `pauta:${p?.id}`
}

/** true si `a` y `b` son la misma salida (dos cuentas del mismo grupo, no dos pautas). */
export function mismaSesion(a, b) {
  return Boolean(a?.sesion_id) && a.sesion_id === b?.sesion_id
}

/** Salidas distintas en una lista de pautas (las de una misma sesión cuentan una vez). */
export function contarSalidas(pautas) {
  return new Set((pautas ?? []).map(sesionKey)).size
}

/** Las otras pautas de la misma salida (misma sesión), activas y sin incluir a `pauta`. */
export function hermanasDeSalida(pauta, pautas) {
  if (!pauta?.sesion_id) return []
  return (pautas ?? []).filter(
    (p) => p.id !== pauta.id && !p.deleted_at && p.sesion_id === pauta.sesion_id,
  )
}

/**
 * Salidas del mismo día a las que `candidate` se puede vincular como "la misma salida": otras
 * pautas con la MISMA hora de salida que todavía no son de su sesión. Se agrupan por sesión,
 * así que un grupo ya vinculado (3 cuentas de San Lucas) se ofrece como una sola opción.
 *
 * La coincidencia de hora es solo el indicio para ofrecerlo; vincular siempre lo afirma una
 * persona (checkbox en AgendarDialog/PautaFormModal), nunca se deduce sola — dos clientes a la
 * misma hora pueden ser una salida de grupo o un error de agenda, y solo quien coordina sabe.
 * @param {object} candidate  { salida, sesion_id, ... }
 * @param {Array} sameDayPautas  las demás pautas activas del mismo día (sin `candidate`)
 * @returns {Array<{key:string, sesionId:string|null, pautas:Array, label:string}>}
 */
export function salidasVinculables(candidate, sameDayPautas) {
  if (!candidate?.salida) return []
  const grupos = new Map()
  ;(sameDayPautas ?? []).forEach((p) => {
    if (!p.salida || hhmm(p.salida) !== hhmm(candidate.salida)) return
    if (mismaSesion(candidate, p)) return
    const key = sesionKey(p)
    if (!grupos.has(key)) grupos.set(key, { key, sesionId: p.sesion_id ?? null, pautas: [] })
    grupos.get(key).pautas.push(p)
  })
  return [...grupos.values()].map((g) => ({
    ...g,
    label: g.pautas.map((p) => p.client_name || 'sin cliente').join(', '),
  }))
}

/** Normaliza 'HH:MM:SS' (formato `time` de Postgres) a 'HH:MM' para comparar como string. */
function hhmm(value) {
  return value ? String(value).slice(0, 5) : value
}

/**
 * `llegada` es la HORA DE PAUTA: la hora a la que debe llegar el equipo al lugar. `true` si hay
 * salida y hora de pauta y la hora de pauta no es posterior a la salida (el equipo no puede
 * llegar antes ni a la misma hora en que sale: suele ser la hora de la pauta escrita como salida).
 */
export function horaPautaNoPosterior(salida, llegada) {
  if (!salida || !llegada) return false
  return hhmm(llegada) <= hhmm(salida)
}

/**
 * Fin asumido de una pauta sin `llegada`: `salida` + ASSUMED_DURATION_HOURS, topado al
 * final del día (una pauta no se derrama al día siguiente a efectos de disponibilidad).
 * @param {string|null} salida  'HH:MM' o 'HH:MM:SS'
 * @returns {string|null} 'HH:MM', o null si no hay salida
 */
export function assumedEnd(salida) {
  if (!salida) return null
  const [h, m] = hhmm(salida).split(':').map(Number)
  const end = h + ASSUMED_DURATION_HOURS
  return end >= 24 ? '24:00' : `${pad(end)}:${pad(m)}`
}

/**
 * Compara dos rangos horarios ('HH:MM' o 'HH:MM:SS') y devuelve true si se solapan. Los
 * rangos son SEMIABIERTOS [inicio, fin): una pauta que llega a las 11:00 y otra que sale a
 * las 11:00 NO se consideran solapadas (la agenda se arma en bloques consecutivos).
 *
 * Un rango con inicio pero SIN fin se trata como un instante — solo se afirma lo que se
 * sabe con certeza: que el recurso está ocupado en ese momento exacto. Rellenar el fin con
 * una duración estimada es responsabilidad del llamador (ver `assumedEnd`), justamente para
 * que "seguro" y "probable" no se confundan.
 */
export function timeRangesOverlap(aStart, aEnd, bStart, bEnd) {
  const [as, ae, bs, be] = [aStart, aEnd, bStart, bEnd].map(hhmm)
  const missing = (start, end) => !start && !end
  const isInstant = (start, end) => Boolean(start) && !end

  if (missing(as, ae) || missing(bs, be)) return false

  if (isInstant(as, ae) && isInstant(bs, be)) return as === bs
  if (isInstant(as, ae)) return as >= bs && as < be
  if (isInstant(bs, be)) return bs >= as && bs < ae

  return as < be && bs < ae
}

/** Solapamiento usando la ventana asumida de 3 h cuando falta la hora de llegada. */
function assumedRangesOverlap(a, b) {
  return timeRangesOverlap(
    a.salida,
    a.llegada ?? assumedEnd(a.salida),
    b.salida,
    b.llegada ?? assumedEnd(b.salida),
  )
}

/**
 * Conflictos de disponibilidad al asignar `candidate.recurso_ids` (la pauta YA con los
 * cambios propuestos aplicados, no la pauta original). `sameDayPautas` son las demás
 * pautas activas ('programada'|'realizada') del mismo `pauta_date`, en CUALQUIER línea
 * (la disponibilidad de un recurso no respeta el alcance por línea que ve la coordinadora)
 * y sin incluir a `candidate` mismo.
 *
 * Hay DOS niveles de certeza, y de ahí que un choque de horario a veces bloquee y a veces
 * solo avise:
 *
 * - `blocking`: el choque es un HECHO, porque se deduce solo de horas reales guardadas
 *   (`timeRangesOverlap` trata una pauta sin `llegada` como el instante de su salida —
 *   no inventa duración). Basta un choque para bloquear el guardado completo.
 * - `warnings` de tipo `probable_overlap`: los rangos NO chocan con las horas reales, pero
 *   sí al rellenar la `llegada` faltante con `ASSUMED_DURATION_HOURS`. Como el choque
 *   depende de una suposición, se pregunta en vez de bloquear.
 * - `warnings` de tipo `daily_limit`: el recurso alcanza `RESOURCE_DAILY_LIMIT` SALIDAS ese
 *   día (`contarSalidas`, no filas). Solo se avisa por recursos nuevos respecto a
 *   `previousRecursoIds`, para no repetir el aviso al tocar otro campo de una pauta que ya
 *   tenía 3+ y no cambió sus recursos. `probable_overlap` NO se filtra por
 *   `previousRecursoIds`: mover la hora de una pauta con recursos ya asignados es justamente
 *   cuando puede nacer un choque nuevo.
 *
 * Las pautas de la MISMA SESIÓN que `candidate` (`mismaSesion`) se descartan antes de todo lo
 * anterior: son las otras cuentas de la misma salida, así que no son un choque de horario
 * (sus horas son idénticas a propósito) ni carga adicional. Es el equivalente a la exención
 * por mismo cliente de `estudioConflicts` y de la constraint `av_pautas_estudio_sin_solape`.
 * @param {object} candidate  { recurso_ids, pauta_date, salida, llegada, ... }
 * @param {Array} sameDayPautas
 * @param {Map<string,object>} usersById
 * @param {string[]} [previousRecursoIds]  recurso_ids antes del cambio (para no repetir avisos)
 * @returns {{blocking: Array<{resourceId:string,name:string,pauta:object}>, warnings: Array<object>}}
 */
export function resourceConflicts(candidate, sameDayPautas, usersById, previousRecursoIds = []) {
  const recursos = candidate.recurso_ids ?? []
  const prevSet = new Set(previousRecursoIds)
  const nameOf = (id) => {
    const u = usersById?.get(id)
    return u ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() : id
  }

  const blocking = []
  const warnings = []

  recursos.forEach((resourceId) => {
    const pautasDelRecurso = sameDayPautas.filter(
      (p) => (p.recurso_ids ?? []).includes(resourceId) && !mismaSesion(candidate, p),
    )
    const name = nameOf(resourceId)

    const clash = pautasDelRecurso.find((p) =>
      timeRangesOverlap(candidate.salida, candidate.llegada, p.salida, p.llegada),
    )
    if (clash) {
      blocking.push({ resourceId, name, pauta: clash })
      return // un choque seguro ya bloquea; no hace falta además avisar nada más
    }

    const probable = pautasDelRecurso.find((p) => assumedRangesOverlap(candidate, p))
    if (probable) {
      warnings.push({ kind: 'probable_overlap', resourceId, name, pauta: probable })
    }

    if (!prevSet.has(resourceId)) {
      const count = contarSalidas(pautasDelRecurso) + 1 // + la propia `candidate`
      if (count >= RESOURCE_DAILY_LIMIT) {
        warnings.push({ kind: 'daily_limit', resourceId, name, count })
      }
    }
  })

  return { blocking, warnings }
}

// ─── Alcance por línea ──────────────────────────────────────────────────────

/**
 * Pautas dentro del alcance de una línea, o todas si `lineId` es null/undefined.
 *
 * `generalLineId` es el id de la línea general "Independientes" (`metric_lines.is_general`):
 * las pautas sin línea (cuentas con `line_id = null`) se resuelven a ella en lectura, igual
 * que hace Chequeo con las cuentas (ver `effectiveLineId` en utils/lineFilters.js). El
 * snapshot guardado en `av_pautas.line_id` no cambia — sigue siendo null.
 */
export function pautasInScope(pautas, lineId, generalLineId = null) {
  if (!lineId) return pautas
  return pautas.filter((p) => (p.line_id ?? generalLineId) === lineId)
}

/**
 * Pautas del mes que se está viendo en el calendario (`year`/`month`, 1-12): la tabla de
 * seguimiento y los recuadros de resumen deben reflejar el mes navegado, no siempre el
 * total general. Las pautas sin `pauta_date` (solicitudes sin fecha deseada, o agendadas
 * "por agendar") no pertenecen a ningún mes todavía, así que se mantienen visibles sin
 * importar el mes — de lo contrario desaparecerían de la tabla hasta que alguien les
 * ponga fecha, escondiendo justo lo que falta agendar.
 */
export function pautasInMonth(pautas, year, month) {
  return pautas.filter((p) => {
    if (!p.pauta_date) return true
    const [y, m] = p.pauta_date.split('-').map(Number)
    return y === year && m === month
  })
}

/** Nombre del mes+año de una fecha 'YYYY-MM-DD', para el aviso "↗ mes" de una fila anclada. */
export function monthLabel(dateStr) {
  if (!dateStr) return ''
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-VE', { month: 'long', year: 'numeric' })
}

/** Clave de orden de la Agenda: fecha + hora de salida, sin fecha al final. */
export function agendaSortKey(p) {
  return `${p.pauta_date || '9999-99-99'}T${(p.salida || '99:99:99').padEnd(8, '0')}`
}

/**
 * Orden estable de la Agenda por fecha+salida, desempatando por id — evita que dos pautas
 * con la misma clave (p. ej. sin fecha) intercambien posición entre renders sin haber
 * cambiado nada.
 */
export function sortAgenda(pautas) {
  return [...pautas].sort((a, b) => {
    const ka = agendaSortKey(a)
    const kb = agendaSortKey(b)
    if (ka !== kb) return ka < kb ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

// ─── Flujo de aprobación ────────────────────────────────────────────────────

/**
 * Brief mínimo completo para poder solicitar una pauta: cliente + algo que diga de qué va
 * (tema, enlace de grilla o descripción de piezas). Antes exigía grilla o descripción; el
 * formulario nuevo pide el tema como campo principal.
 */
export function briefComplete(pauta) {
  const filled = (v) => Boolean(v && String(v).trim())
  return Boolean(
    pauta.client_id && (filled(pauta.tema) || filled(pauta.link) || filled(pauta.piezas_desc)),
  )
}

/**
 * Traduce el error crudo de Supabase/Postgres de una operación sobre `av_pautas` a un
 * mensaje en español apto para mostrar en la tabla — sin jerga técnica ni el texto del
 * motor (ver AvPhaseTable.jsx/PautaDetailModal.jsx, banners que antes mostraban
 * `err.message` tal cual, p. ej. "operator does not exist: uuid = text").
 */
export function pautaErrorMessage(err) {
  if (!err) return null
  const raw = err.message || ''
  if (/permiso para cambiar la fecha de entrega/i.test(raw)) {
    return 'No tienes permiso para cambiar la fecha de entrega de las piezas.'
  }
  if (
    err.code === '42501' ||
    /row-level security/i.test(raw) ||
    /no autorizado para modificar los recursos/i.test(raw)
  ) {
    return 'No tienes permiso para editar esta pauta.'
  }
  if (err.code === '23P01' || /av_pautas_estudio_sin_solape/.test(raw)) {
    return 'El estudio ya está ocupado en ese horario. Elige otra hora o cambia el lugar.'
  }
  if (err.code === '23505' && /lote_unico/.test(raw)) {
    return 'Ese editor ya tiene ese formato asignado en esta pauta. Recarga la página.'
  }
  if (/no se puede bajar la cantidad/i.test(raw)) {
    return 'No se pueden bajar las asignadas: hay videos en edición o listos. Devuélvelos a Pendiente o cancélalos primero.'
  }
  return 'No se pudo guardar el cambio. Vuelve a intentarlo; si sigue pasando, avisa a soporte.'
}

// ─── Analítica (piezas por línea / rendimiento por recurso) ────────────────

/** true si `piezas_por_formato` trae datos reales (camino "formato"), no el legacy '{}'. */
function hasFormatoBreakdown(pauta) {
  return Object.keys(pauta.piezas_por_formato ?? {}).length > 0
}

/**
 * Agrega piezas totales/editadas de las pautas 'realizada' por línea. `totales`/`editadas`
 * son la suma cruda de las columnas (video + foto) — esta analítica sigue mostrando el
 * total sin filtrar, a diferencia del indicador «6. Nº Piezas vs Piezas editadas» de
 * Reportes → Operaciones (avPautasApi.countPiezasForLine → sumPiezasVideoForLine), que
 * desde el ajuste de solo-video cuenta menos que este `totales`/`editadas` cuando hay
 * piezas de foto en el mes — a propósito, ambos números miden cosas distintas.
 * `porGrupo` es el desglose adicional Video/Reel vs Foto: pautas con desglose por formato
 * reparten ahí; pautas legacy (sin `piezas_por_formato`) caen enteras en `sinDesglose`.
 * @param {Array} pautas
 * @param {Array<{id:string,name:string}>} lines
 * @returns {Array<{lineId:string, label:string, totales:number, editadas:number,
 *   porGrupo: {av:{totales:number,editadas:number}, foto:{totales:number,editadas:number},
 *              sinDesglose:{totales:number,editadas:number}}}>}
 */
export function aggregatePiezasByLine(pautas, lines, generalLineId = null) {
  const byLine = new Map()
  const emptyGrupo = () => ({ totales: 0, editadas: 0 })
  pautas.forEach((p) => {
    // Las pautas sin línea cuentan para la línea general "Independientes" (si la empresa la
    // tiene); sin ella se siguen ignorando, como antes.
    const lineId = p.line_id ?? generalLineId
    if (p.status !== 'realizada' || !lineId) return
    if (!byLine.has(lineId)) {
      const line = lines.find((l) => l.id === lineId)
      byLine.set(lineId, {
        lineId,
        label: line?.name ?? 'Sin línea',
        totales: 0,
        editadas: 0,
        porGrupo: { av: emptyGrupo(), foto: emptyGrupo(), sinDesglose: emptyGrupo() },
      })
    }
    const entry = byLine.get(lineId)
    entry.totales += Number(p.piezas_totales) || 0
    entry.editadas += Number(p.piezas_editadas) || 0

    if (hasFormatoBreakdown(p)) {
      const breakdown = piezasPorFormato(p)
      Object.entries(breakdown).forEach(([code, { salieron, editadas }]) => {
        const group = formatGroupOf(code)
        if (!group) return
        entry.porGrupo[group].totales += salieron
        entry.porGrupo[group].editadas += editadas
      })
    } else {
      entry.porGrupo.sinDesglose.totales += Number(p.piezas_totales) || 0
      entry.porGrupo.sinDesglose.editadas += Number(p.piezas_editadas) || 0
    }
  })
  return [...byLine.values()]
}

/**
 * Rendimiento por recurso, separado por grupo de formato (Video/Reel vs Foto) — reemplaza
 * a la antigua `aggregateByResource`, que le atribuía el total COMPLETO de la pauta a cada
 * recurso de `recurso_ids` (dos camarógrafos en una pauta de 10 piezas daban 20 "grabadas"
 * cada uno) y sumaba fotos con videos en un solo número.
 *
 * `graba*` sale, en orden de preferencia, de tres caminos — los tres marcan `grabaEstimado`
 * salvo el primero, porque solo el reparto explícito dice con certeza quién hizo qué:
 *   1. Reparto explícito por persona (`grabacion_por_formato`, ver `grabacionPorFormato`) —
 *      exacto, no estimado.
 *   2. Sin reparto por persona pero con desglose por formato de la pauta
 *      (`piezas_por_formato`, lo que el coordinador carga como "Salieron" en el detalle):
 *      se le atribuye a CADA recurso de `recurso_ids` el desglose completo de la pauta
 *      (video/foto), no solo un total ciego — sigue siendo estimado porque no reparte
 *      entre varios recursos, pero ya distingue formato.
 *   3. Ni reparto ni desglose por formato (pauta completamente legacy): el total ciego de
 *      siempre, en `grabaSinDesglose` (`recurso_ids` × `piezas_totales`).
 *
 * `edita*` sigue siendo pieza por pieza (`editor_user_id`/`piezaListas`), ahora ruteado por
 * `pz.formato` a través de `formatGroupOf`; si la pauta tiene un solo formato activo, las
 * piezas sin `formato` propio se imputan a ese grupo (determinista) en vez de cargarlas
 * todas a `editaOtro`. Pautas sin filas en `piezasByPauta` caen al camino legacy
 * (`edita_user_id`/`piezas_editadas`), igual que antes.
 *
 * Agrupa por ID de recurso, no por nombre — dos personas homónimas ya no se fusionan.
 *
 * `cnpAv` (opcional) suma además las piezas editadas de CNP de audiovisual (`cnp_requests`
 * con `is_audiovisual = true`) — un pedido espontáneo de cliente para editar un clip, que NO
 * pasa por una pauta. Se contabilizan en `editaCnp`, incluido en el total `edita`, pero se
 * mantienen separadas del resto de `edita*` para poder mostrar cuántas de las piezas
 * editadas de un recurso vienen de CNP vs. de pautas. Deliberadamente NO tocan
 * `sumPiezasVideoForLine`/`sumPiezasVideoBreakdownForLine`: en el reporte por línea (indicador
 * «6») los CNP de audiovisual son una fuente aparte (`sumCnpAudiovisual`), no se mezclan con
 * las piezas de las pautas.
 * @param {Array} pautas
 * @param {Map<string,object>} usersById
 * @param {Map<string,Array>} [piezasByPauta] — pauta_id → piezas de esa pauta
 * @param {Array} [cnpAv] — CNP de audiovisual (`is_audiovisual = true`) a incluir
 * @returns {Array<{id:string, name:string, grabaAv:number, grabaFoto:number,
 *   grabaSinDesglose:number, grabaEstimado:boolean, editaAv:number, editaFoto:number,
 *   editaOtro:number, editaCnp:number, graba:number, edita:number}>}
 */
export function aggregateResourcePerformance(pautas, usersById, piezasByPauta, cnpAv = []) {
  const byId = new Map()
  const ensure = (id, name) => {
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        name,
        grabaV: 0,
        grabaR: 0,
        grabaAv: 0,
        grabaFoto: 0,
        grabaSinDesglose: 0,
        grabaEstimado: false,
        editaV: 0,
        editaR: 0,
        editaAv: 0,
        editaFoto: 0,
        editaOtro: 0,
        editaCnp: 0,
      })
    }
    return byId.get(id)
  }
  const nameOf = (id) => {
    if (isExternalId(id)) return usersById?.get(id) ? editorLabel(id, usersById) : id
    const u = usersById?.get(id)
    return u ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || id : id
  }
  // Suma a grabaAv/grabaFoto y, además, al subtipo exacto (grabaV/grabaR) cuando se conoce.
  const addGraba = (entry, code, n) => {
    const group = formatGroupOf(code)
    if (!group) return
    entry[group === 'av' ? 'grabaAv' : 'grabaFoto'] += n
    if (code === 'V') entry.grabaV += n
    if (code === 'R') entry.grabaR += n
  }

  pautas.forEach((p) => {
    if (p.status !== 'realizada') return

    // ─ Grabación ─
    if (hasGrabacionReparto(p)) {
      const reparto = grabacionPorFormato(p)
      FORMAT_KEYS.forEach((code) => {
        Object.entries(reparto[code] ?? {}).forEach(([id, n]) => {
          addGraba(ensure(id, nameOf(id)), code, n)
        })
      })
    } else if (hasFormatoBreakdown(p)) {
      // Sin reparto por persona, pero la pauta sí sabe cuánto "salió" de cada formato
      // (piezas_por_formato, cargado a mano en el detalle desde antes de esta función) —
      // se usa ese desglose en vez de tirar todo a "sin desglosar". Sigue siendo una
      // estimación (se le atribuye el total completo a cada recurso, sin saber quién hizo
      // qué), por eso sigue marcando grabaEstimado.
      const breakdown = piezasPorFormato(p)
      ;(p.recurso_ids ?? []).forEach((id) => {
        const entry = ensure(id, nameOf(id))
        Object.entries(breakdown).forEach(([code, { salieron }]) => addGraba(entry, code, salieron))
        entry.grabaEstimado = true
      })
    } else {
      const piezasTotales = Number(p.piezas_totales) || 0
      ;(p.recurso_ids ?? []).forEach((id) => {
        const entry = ensure(id, nameOf(id))
        entry.grabaSinDesglose += piezasTotales
        entry.grabaEstimado = true
      })
    }

    // ─ Edición ─
    const piezas = piezasByPauta?.get(p.id)
    if (piezas?.length) {
      const soloFormato = (p.formats ?? []).length === 1 ? p.formats[0] : null
      piezas
        .filter((pz) => pz.status !== 'cancelado')
        .forEach((pz) => {
          if (!pz.editor_user_id) return
          const entry = ensure(pz.editor_user_id, nameOf(pz.editor_user_id))
          const code = pz.formato ?? soloFormato
          const group = formatGroupOf(code)
          const n = piezaListas(pz)
          if (group === 'av') {
            entry.editaAv += n
            if (code === 'V') entry.editaV += n
            if (code === 'R') entry.editaR += n
          } else if (group === 'foto') entry.editaFoto += n
          else entry.editaOtro += n
        })
    } else if (p.edita_user_id || p.edita_other) {
      const id = p.edita_user_id ?? `other:${p.edita_other}`
      const entry = ensure(id, p.edita_user_id ? nameOf(id) : p.edita_other)
      entry.editaOtro += Number(p.piezas_editadas) || 0
    }
  })

  cnpAv.forEach((cnp) => {
    if (!cnp?.assignee_id) return
    const entry = ensure(cnp.assignee_id, nameOf(cnp.assignee_id))
    entry.editaCnp += cnpPiecesDelivered(cnp)
  })

  return [...byId.values()]
    .map((r) => ({
      ...r,
      graba: r.grabaAv + r.grabaFoto + r.grabaSinDesglose,
      edita: r.editaAv + r.editaFoto + r.editaOtro + r.editaCnp,
    }))
    .sort((a, b) => b.graba + b.edita - (a.graba + a.edita))
}

/** Suma piezas totales/editadas de las pautas 'realizada' de una línea en un período. */
export function sumPiezasForLine(pautas) {
  return pautas.reduce(
    (acc, p) => {
      if (p.status !== 'realizada') return acc
      acc.piezas += Number(p.piezas_totales) || 0
      acc.editadas += Number(p.piezas_editadas) || 0
      return acc
    },
    { piezas: 0, editadas: 0 },
  )
}

/**
 * Fuente «CNP audiovisual» del indicador «6. Nº Piezas vs Piezas editadas»: los CNP con
 * `is_audiovisual` son pedidos de SOLO edición (el material ya está grabado), así que no
 * son piezas que salieron de una pauta y NO se mezclan con `piezas`/`editadas` de las
 * pautas — van como fuente aparte, con su propio solicitado/entregado, igual que CNP y
 * Gestión de Tareas en «4. Solicitudes». Cuenta piezas (`cnpPieceCount`) y entregadas
 * (`cnpPiecesDelivered`: un CNP Terminado cuenta todas). El llamador acota línea y mes
 * (`created_at`, el mismo criterio que Solicitudes).
 * @param {Array} cnpAv — CNP de audiovisual de la línea y el mes
 * @returns {{solicitudes:number, entregados:number}}
 */
export function sumCnpAudiovisual(cnpAv) {
  return (cnpAv ?? []).reduce(
    (acc, c) => ({
      solicitudes: acc.solicitudes + cnpPieceCount(c),
      entregados: acc.entregados + cnpPiecesDelivered(c),
    }),
    { solicitudes: 0, entregados: 0 },
  )
}

/**
 * Suma de piezas de VIDEO (grupo `av` = Video de marca + Reel, `FORMAT_GROUPS.av`) de las
 * pautas 'realizada' de una línea en un período — alimenta el indicador «6. Nº Piezas vs
 * Piezas editadas» del reporte, que solo mide video (las fotos dejaron de contar). Total
 * combinado de `sumPiezasVideoBreakdownForLine` (video4k + reel + sinDesglose) — ver esa
 * función para el criterio exacto de qué pauta cuenta y cómo se reparte entre subtipos.
 * @param {Array} pautas
 * @returns {{piezas:number, editadas:number}}
 */
export function sumPiezasVideoForLine(pautas) {
  const { video4k, reel, sinDesglose } = sumPiezasVideoBreakdownForLine(pautas)
  return {
    piezas: video4k.piezas + reel.piezas + sinDesglose.piezas,
    editadas: video4k.editadas + reel.editadas + sinDesglose.editadas,
  }
}

/**
 * Igual que `sumPiezasVideoForLine`, pero desglosada por subtipo de video — Video 4K
 * (formato `V`, "Video de marca") vs Reel (formato `R`) — para mostrar la distinción en el
 * indicador «6. Nº Piezas vs Piezas editadas» del reporte, además del total combinado.
 * - Pauta con desglose por formato: V va a `video4k`, R va a `reel` (Foto sigue sin contar).
 * - Pauta legacy (sin desglose) de un solo subtipo (`formats` = solo V, o solo R, sin F):
 *   se atribuye entera a ese subtipo.
 * - Pauta legacy con AMBOS V y R (sin desglose ni forma de saber cuánto es de cada uno):
 *   cae en `sinDesglose` — sigue siendo video (cuenta en el total de `sumPiezasVideoForLine`
 *   y en `calcPiezas`), pero no se puede repartir entre las dos columnas visibles.
 * @param {Array} pautas
 * @returns {{video4k:{piezas:number,editadas:number}, reel:{piezas:number,editadas:number},
 *   sinDesglose:{piezas:number,editadas:number}}}
 */
export function sumPiezasVideoBreakdownForLine(pautas) {
  const emptyGrupo = () => ({ piezas: 0, editadas: 0 })
  const out = { video4k: emptyGrupo(), reel: emptyGrupo(), sinDesglose: emptyGrupo() }
  pautas.forEach((p) => {
    if (p.status !== 'realizada') return
    if (hasFormatoBreakdown(p)) {
      const breakdown = piezasPorFormato(p)
      if (breakdown.V) {
        out.video4k.piezas += breakdown.V.salieron
        out.video4k.editadas += breakdown.V.editadas
      }
      if (breakdown.R) {
        out.reel.piezas += breakdown.R.salieron
        out.reel.editadas += breakdown.R.editadas
      }
      return
    }
    const formats = p.formats ?? []
    const hasV = formats.includes('V')
    const hasR = formats.includes('R')
    if (formats.includes('F') || (!hasV && !hasR)) return
    const piezas = Number(p.piezas_totales) || 0
    const editadas = Number(p.piezas_editadas) || 0
    const target = hasV && hasR ? out.sinDesglose : hasV ? out.video4k : out.reel
    target.piezas += piezas
    target.editadas += editadas
  })
  return out
}

// ─── Piezas editadas «al último día del mes» (desde PIEZAS_FIN_DE_MES_START) ───
//
// El contador vivo de `piezas_por_formato[c].editadas` sigue subiendo cuando se edita después de
// terminado el mes. Desde noviembre 2026 el reporte (y Datos) toman lo editado como estaba el
// último día del mes, leyéndolo del historial de «listas» vía la RPC `av_lotes_listas_a_fecha`.
// Estas funciones son PURAS: reciben las filas de esa RPC y devuelven copias, sin tocar la entrada.

/** ¿El mes (year, month 1-12) usa «editadas al último día del mes»? */
export function usaEditadasFinDeMes(year, month) {
  const s = PIEZAS_FIN_DE_MES_START
  return year > s.year || (year === s.year && month >= s.month)
}

/**
 * ¿El reporte de ese mes muestra la línea «pendiente de meses anteriores»? Solo desde el mes
 * SIGUIENTE al corte: en el primer mes de la regla (nov-2026) no puede haber pendientes previos.
 */
export function muestraPendientesPrevios(year, month) {
  return usaEditadasFinDeMes(year, month) && inicioMesISO(year, month) > inicioCorteISO()
}

/** Primer día del mes como 'YYYY-MM-DD' (sin pasar por Date.toISOString: no hay desfase de zona). */
export function inicioMesISO(year, month) {
  return `${year}-${pad(month)}-01`
}

/** Último día del mes como 'YYYY-MM-DD' (bisiestos incluidos, sin desfase de zona). */
export function finDeMesISO(year, month) {
  const last = new Date(year, month, 0).getDate()
  return `${year}-${pad(month)}-${pad(last)}`
}

/** Primer día desde el que rige la regla nueva, 'YYYY-MM-DD'. */
export function inicioCorteISO() {
  return inicioMesISO(PIEZAS_FIN_DE_MES_START.year, PIEZAS_FIN_DE_MES_START.month)
}

/**
 * Agrupa las filas de `av_lotes_listas_a_fecha` por pauta y formato.
 * @param {Array<{pauta_id:string, formato:string, listas:number}>} rows
 * @returns {Map<string, Record<string, number>>} pauta_id → { V?, R?, F? } (suma de listas)
 */
export function listasAFechaPorPauta(rows) {
  const out = new Map()
  ;(rows ?? []).forEach((r) => {
    if (!r?.pauta_id || !r.formato) return
    const entry = out.get(r.pauta_id) ?? {}
    entry[r.formato] = (entry[r.formato] ?? 0) + (Number(r.listas) || 0)
    out.set(r.pauta_id, entry)
  })
  return out
}

/**
 * Copias de las pautas con lo editado como estaba en la fecha de las `listas`. Para que
 * `sumPiezasVideoBreakdownForLine` y compañía funcionen sin cambios.
 * - Con desglose: `piezas_por_formato[c].editadas = min(salieron, listas[c] ?? 0)` y la columna
 *   cruda `piezas_editadas` = Σ de esos valores (como la deja el trigger).
 * - Legacy (sin desglose): `piezas_editadas = min(piezas_totales, Σ formatos)`.
 * `salieron`/`piezas_totales` no se tocan (siguen vivos). No muta la entrada.
 * @param {Array} pautas
 * @param {Map<string, Record<string, number>>} porPauta — salida de `listasAFechaPorPauta`
 */
export function withEditadasAFecha(pautas, porPauta) {
  return (pautas ?? []).map((p) => {
    const listas = porPauta?.get(p.id) ?? {}
    if (hasFormatoBreakdown(p)) {
      const next = {}
      Object.entries(p.piezas_por_formato).forEach(([code, entry]) => {
        const salieron = Math.max(0, Number(entry?.salieron) || 0)
        next[code] = { ...entry, editadas: Math.min(salieron, listas[code] ?? 0) }
      })
      // `piezas_editadas` (columna cruda, suma de todos los formatos; la usa la tarjeta «piezas por
      // línea» de Datos) también se recalcula: el trigger la deja siempre igual a Σ editadas.
      const piezasEditadas = Object.values(next).reduce((acc, e) => acc + e.editadas, 0)
      return { ...p, piezas_por_formato: next, piezas_editadas: piezasEditadas }
    }
    const total = Math.max(0, Number(p.piezas_totales) || 0)
    const suma = Object.values(listas).reduce((acc, n) => acc + n, 0)
    return { ...p, piezas_editadas: Math.min(total, suma) }
  })
}

/**
 * Copias de los lotes de cada pauta con `listas` como estaban en la fecha pedida (para Datos).
 * Un lote que no aparece en las filas (se creó después de esa fecha) queda en 0.
 * @param {Map<string, Array>} piezasByPauta — pauta_id → lotes
 * @param {Array<{pieza_id:string, listas:number}>} rows — salida de la RPC
 * @returns {Map<string, Array>}
 */
export function piezasByPautaAFecha(piezasByPauta, rows) {
  const byPieza = new Map((rows ?? []).map((r) => [r.pieza_id, Number(r.listas) || 0]))
  const out = new Map()
  ;(piezasByPauta ?? new Map()).forEach((lotes, pautaId) => {
    out.set(
      pautaId,
      lotes.map((pz) => (pz.es_lote ? { ...pz, listas: byPieza.get(pz.id) ?? 0 } : pz)),
    )
  })
  return out
}

/**
 * Lo que quedó sin editar de meses anteriores, SOLO video (V+R): línea informativa del reporte,
 * no entra al puntaje. Recibe pautas previas ya transformadas con `withEditadasAFecha` a la fecha
 * del reporte.
 * @returns {{piezas:number, editadas:number, pendientes:number}}
 */
export function pendientesPrevios(pautasPrevias) {
  const { piezas, editadas } = sumPiezasVideoForLine(pautasPrevias ?? [])
  return { piezas, editadas, pendientes: Math.max(0, piezas - editadas) }
}

// ─── Checklist de piezas por editor (av_pauta_piezas) ──────────────────────

/**
 * Cuántas unidades representa una fila del checklist: 1 para una pieza normal (video/reel/
 * foto suelta), `cantidad` para un lote (ej. "Fotos" repartidas a un editor). Único lugar
 * donde vive la dualidad fila/lote — el resto del código pregunta por unidades, no por
 * filas.
 */
export function piezaUnidades(pz) {
  return pz?.es_lote ? Number(pz.cantidad) || 1 : 1
}

/** Cuántas de las unidades de una fila ya están terminadas (ver `piezaUnidades`). */
export function piezaListas(pz) {
  if (!pz) return 0
  return pz.es_lote ? Number(pz.listas) || 0 : pz.status === 'listo' ? 1 : 0
}

/**
 * Unidades de trabajo VIVO de un conjunto de piezas: suma `piezaUnidades` excluyendo las
 * 'cancelado' (no son trabajo pendiente ni hecho). Única fuente de esta regla — la usan
 * `piezasProgress`, el cupo `faltantes` del modal de detalle y `distributePiezas`, para que
 * una pieza cancelada no quede ocupando su lugar para siempre.
 * @param {Array} piezas
 * @returns {number}
 */
export function piezasUnidadesActivas(piezas) {
  return (piezas ?? [])
    .filter((pz) => pz.status !== 'cancelado')
    .reduce((sum, pz) => sum + piezaUnidades(pz), 0)
}

/**
 * Progreso del checklist de una pauta: unidades terminadas sobre el total de unidades
 * activas (las canceladas no cuentan ni para el numerador ni para el denominador — no son
 * trabajo pendiente ni trabajo hecho). Un lote de 50 fotos con 32 listas cuenta como 50/32,
 * no como 1 fila.
 * @param {Array} piezas — piezas de UNA pauta
 * @returns {{total:number, listas:number, canceladas:number, pct:number}}
 */
export function piezasProgress(piezas) {
  const activas = (piezas ?? []).filter((pz) => pz.status !== 'cancelado')
  const total = piezasUnidadesActivas(piezas)
  const listas = activas.reduce((sum, pz) => sum + piezaListas(pz), 0)
  const canceladas = (piezas ?? []).length - activas.length
  return {
    total,
    listas,
    canceladas,
    pct: total ? Math.round((listas / total) * 100) : 0,
  }
}

/**
 * Agrupa las piezas de una pauta por editor asignado, ordenadas por `position` dentro de
 * cada grupo. La clave `null` agrupa las piezas sin editor (recién creadas por reparto, o
 * huérfanas porque se quitó a su editor del modal).
 * @param {Array} piezas — piezas de UNA pauta
 * @returns {Map<string|null, Array>}
 */
export function piezasByEditor(piezas) {
  const sorted = [...(piezas ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  const grouped = new Map()
  sorted.forEach((pz) => {
    const key = pz.editor_user_id ?? null
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key).push(pz)
  })
  return grouped
}

/** Código de formato que siempre se reparte como lote (ver createLotePieza en avPautasApi.js). */
export const FOTO_FORMAT = 'F'

// ─── Piezas por formato (Video/Reel/Foto) de una pauta 'realizada' ─────────

/**
 * Desglose de piezas por formato de una pauta, acotado a los formatos marcados en
 * `pauta.formats` (en el orden fijo V/R/F) — si un formato marcado todavía no tiene
 * conteo se completa con ceros, y los formatos no marcados no aparecen aunque quedara
 * basura de un desmarcado anterior en la columna.
 * @param {{formats?: string[], piezas_por_formato?: object}} pauta
 * @returns {Record<'V'|'R'|'F', {salieron:number, editadas:number}>}
 */
export function piezasPorFormato(pauta) {
  const formats = pauta.formats ?? []
  const raw = pauta.piezas_por_formato ?? {}
  const out = {}
  FORMAT_KEYS.filter((code) => formats.includes(code)).forEach((code) => {
    const entry = raw[code] ?? {}
    out[code] = {
      salieron: Math.max(0, Number(entry.salieron) || 0),
      editadas: Math.max(0, Number(entry.editadas) || 0),
    }
  })
  return out
}

/**
 * Siguiente valor de `piezas_por_formato` tras editar un campo de un formato — listo
 * para mandar a `onFields(pauta, { piezas_por_formato: ... })`. Poda a los formatos
 * actualmente marcados en la pauta (si se desmarca un formato, su conteo desaparece) y
 * clampea el valor editado a un entero >= 0.
 * @param {object} pauta
 * @param {'V'|'R'|'F'} code
 * @param {'salieron'|'editadas'} key
 * @param {number|string} value
 */
export function setPiezaFormatoCount(pauta, code, key, value) {
  const next = piezasPorFormato(pauta)
  const current = next[code] ?? { salieron: 0, editadas: 0 }
  next[code] = { ...current, [key]: Math.max(0, Math.round(Number(value)) || 0) }
  return next
}

/** Suma `salieron`/`editadas` de un objeto `piezas_por_formato` (ya acotado o crudo). */
export function sumPiezasPorFormato(obj) {
  return Object.values(obj ?? {}).reduce(
    (acc, entry) => ({
      salieron: acc.salieron + (Number(entry?.salieron) || 0),
      editadas: acc.editadas + (Number(entry?.editadas) || 0),
    }),
    { salieron: 0, editadas: 0 },
  )
}

/** 'Reel 3/2 · Foto 5/5' (salieron/editadas) — '' si la pauta no usa el desglose por formato. */
export function formatoBreakdownLabel(pauta) {
  const breakdown = piezasPorFormato(pauta)
  return FORMAT_KEYS.filter((code) => code in breakdown)
    .map((code) => `${FORMAT_LABELS[code]} ${breakdown[code].salieron}/${breakdown[code].editadas}`)
    .join(' · ')
}

// ─── Grabación por formato y por persona (av_pautas.grabacion_por_formato) ─

/**
 * Reparto de la GRABACIÓN de una pauta: cuántas unidades de cada formato grabó cada
 * persona. Antes solo existía `recurso_ids` (quién fue) sin cuánto ni de qué formato —
 * `aggregateResourcePerformance` le atribuía a cada recurso el total completo de la pauta.
 * Acotado a `pauta.formats` (igual criterio que `piezasPorFormato`): un formato desmarcado
 * no aparece aunque quedara basura de un desmarcado anterior en la columna.
 * @param {{formats?: string[], grabacion_por_formato?: object}} pauta
 * @returns {Record<'V'|'R'|'F', Record<string, number>>}  formato -> resourceId -> cantidad
 */
export function grabacionPorFormato(pauta) {
  const formats = pauta.formats ?? []
  const raw = pauta.grabacion_por_formato ?? {}
  const out = {}
  FORMAT_KEYS.filter((code) => formats.includes(code)).forEach((code) => {
    const entry = raw[code] ?? {}
    const byResource = {}
    Object.entries(entry).forEach(([resourceId, value]) => {
      const n = Math.max(0, Math.round(Number(value)) || 0)
      if (n > 0) byResource[resourceId] = n
    })
    out[code] = byResource
  })
  return out
}

/**
 * Siguiente valor de `grabacion_por_formato` tras cambiar la cantidad de un recurso en un
 * formato — listo para `onFields(pauta, { grabacion_por_formato: ... })`. Si la cantidad
 * queda en 0 se BORRA la clave (no deja ceros basura arrastrados de un recurso quitado), y
 * se poda a los formatos actualmente marcados.
 * @param {object} pauta
 * @param {'V'|'R'|'F'} code
 * @param {string} resourceId  user_id de empleado, o `ext:<uuid>`
 * @param {number|string} value
 */
export function setGrabacionCount(pauta, code, resourceId, value) {
  const next = grabacionPorFormato(pauta)
  const current = { ...(next[code] ?? {}) }
  const n = Math.max(0, Math.round(Number(value)) || 0)
  if (n > 0) current[resourceId] = n
  else delete current[resourceId]
  next[code] = current
  return next
}

/**
 * Cuánto se ha repartido vs. cuánto "salió" (`piezas_por_formato[code].salieron`, el dato
 * manual y maestro) de cada formato. `faltan` puede ser negativo si se repartió de más —
 * p. ej. porque alguien bajó "Salieron" después de repartir — y el llamador debe avisarlo,
 * nunca ocultarlo ni corregirlo solo.
 * @param {object} pauta
 * @returns {Record<'V'|'R'|'F', {salieron:number, repartido:number, faltan:number}>}
 */
export function grabacionBalance(pauta) {
  const breakdown = piezasPorFormato(pauta)
  const reparto = grabacionPorFormato(pauta)
  const out = {}
  Object.keys(breakdown).forEach((code) => {
    const salieron = breakdown[code].salieron
    const repartido = Object.values(reparto[code] ?? {}).reduce((sum, n) => sum + n, 0)
    out[code] = { salieron, repartido, faltan: salieron - repartido }
  })
  return out
}

/** Ids (empleados o `ext:<uuid>`) con cantidad repartida > 0 en algún formato, orden V/R/F. */
export function grabacionResourceIds(pauta) {
  const reparto = grabacionPorFormato(pauta)
  const ids = []
  FORMAT_KEYS.forEach((code) => {
    Object.keys(reparto[code] ?? {}).forEach((id) => {
      if (!ids.includes(id)) ids.push(id)
    })
  })
  return ids
}

/** true si la pauta ya tiene algún reparto de grabación cargado (vs. el camino histórico). */
export function hasGrabacionReparto(pauta) {
  return grabacionResourceIds(pauta).length > 0
}

/**
 * Próximo valor de `recurso_ids` tras repartir grabación a gente nueva — unión ADITIVA,
 * nunca quita a nadie (quitar rompería la RLS de av_pauta_piezas, que autoriza por
 * `any(recurso_ids)`, y el historial de disponibilidad de `resourceConflicts`). Devuelve
 * `null` si no hay ids nuevos que agregar, para no disparar un UPDATE ni un evento de
 * realtime de más.
 * @param {{recurso_ids?: string[]}} pauta
 * @param {object} nextGrabacion  valor ya calculado de `grabacion_por_formato`
 * @returns {string[]|null}
 */
export function syncRecursoIds(pauta, nextGrabacion) {
  const current = pauta.recurso_ids ?? []
  const currentSet = new Set(current)
  const ids = []
  FORMAT_KEYS.forEach((code) => {
    Object.keys(nextGrabacion[code] ?? {}).forEach((id) => {
      if (!currentSet.has(id) && !ids.includes(id)) ids.push(id)
    })
  })
  return ids.length ? [...current, ...ids] : null
}

/**
 * Siguiente `piezas_por_formato` con `salieron` DERIVADO de la captura: para cada formato
 * activo, salieron = Σ de lo que registró cada recurso en `grabacion` (ya calculado con
 * `setGrabacionCount`). Conserva `editadas` tal cual (lo recalcula el trigger de BD desde
 * los lotes). Es el único origen de "Salieron" en el módulo rediseñado: no existe un campo
 * aparte que alguien escriba a mano.
 * @param {object} pauta
 * @param {object} grabacion  valor ya calculado de `grabacion_por_formato`
 * @returns {Record<'V'|'R'|'F', {salieron:number, editadas:number}>}
 */
export function syncSalieronFromGrabacion(pauta, grabacion) {
  const next = piezasPorFormato(pauta)
  const antes = grabacionPorFormato(pauta)
  Object.keys(next).forEach((code) => {
    const salieron = Object.values(grabacion?.[code] ?? {}).reduce(
      (sum, n) => sum + (Math.max(0, Math.round(Number(n))) || 0),
      0,
    )
    // Pauta vieja: `salieron` se tecleó a mano y este formato nunca tuvo captura. Tocar
    // otro formato no debe ponerlo en 0 (dejaría la Edición sin cupo).
    const manual = salieron === 0 && Object.keys(antes[code] ?? {}).length === 0
    if (!manual) next[code] = { ...next[code], salieron }
  })
  return next
}

// ─── Lugar y estudio ────────────────────────────────────────────────────────

export const LUGAR_TIPOS = ['estudio', 'locacion']
export const LUGAR_LABELS = { estudio: 'Estudio MDN', locacion: 'Locación' }
export const ESTUDIO_NOMBRE = 'Estudio MDN'
/** Cuántas horas ocupa una pauta en el estudio desde su hora de salida. */
export const STUDIO_WINDOW_HOURS = 2

/** 'Estudio MDN' | texto de la locación | 'Por definir'. */
export function lugarLabel(pauta) {
  if (pauta?.lugar_tipo === 'estudio') return ESTUDIO_NOMBRE
  return (pauta?.place && pauta.place.trim()) || 'Por definir'
}

/**
 * Ventana que ocupa una pauta en el estudio: [salida, salida + STUDIO_WINDOW_HOURS),
 * topada a '24:00' (una pauta no se derrama al día siguiente).
 * @param {string|null} salida 'HH:MM' o 'HH:MM:SS'
 * @returns {{start:string, end:string}|null}
 */
export function studioWindow(salida) {
  if (!salida) return null
  const start = hhmm(salida)
  const [h, m] = start.split(':').map(Number)
  const endH = h + STUDIO_WINDOW_HOURS
  return { start, end: endH >= 24 ? '24:00' : `${pad(endH)}:${pad(m)}` }
}

/**
 * Pautas de estudio del mismo día que chocan con una pauta candidata. Dos niveles:
 *  - `blocking`: pautas 'programada'|'realizada' con hora cuya ventana de 2h se cruza con
 *    la de la candidata. Son hechos confirmados → no se deja guardar.
 *  - `warnings`: 'solicitada' con fecha deseada en ese horario (`kind: 'solicitada'` — una
 *    solicitud no puede vetar a otra; decide quien agenda) y pautas confirmadas de estudio
 *    sin hora (`kind: 'sin_hora'` — no se puede saber si chocan).
 * El mismo cliente (`clientId`) puede solaparse consigo mismo: una sesión partida en dos
 * pautas. Ignora borradas, declinadas, locaciones y la propia pauta (`excludeId`).
 * Espejo en BD: constraint `av_pautas_estudio_sin_solape` (20261002000001).
 * @param {Array} pautas  todas las pautas en memoria (cualquier línea)
 * @param {{date:string, salida:string|null, clientId?:string|null, excludeId?:string|null}} c
 * @returns {{blocking: Array<{pauta:object}>, warnings: Array<{kind:string, pauta:object}>}}
 */
export function estudioConflicts(pautas, { date, salida, clientId = null, excludeId = null }) {
  const out = { blocking: [], warnings: [] }
  if (!date) return out
  const mine = studioWindow(salida)
  ;(pautas ?? []).forEach((p) => {
    if (p.id === excludeId || p.deleted_at) return
    if (p.lugar_tipo !== 'estudio' || p.pauta_date !== date) return
    if (!['programada', 'realizada', 'solicitada'].includes(p.status)) return
    if (clientId && p.client_id && p.client_id === clientId) return
    const theirs = studioWindow(p.salida)
    const confirmed = p.status !== 'solicitada'
    if (!theirs || !mine) {
      if (confirmed) out.warnings.push({ kind: 'sin_hora', pauta: p })
      return
    }
    if (!timeRangesOverlap(mine.start, mine.end, theirs.start, theirs.end)) return
    if (confirmed) out.blocking.push({ pauta: p })
    else out.warnings.push({ kind: 'solicitada', pauta: p })
  })
  return out
}

/**
 * Ocupación del estudio en un día, ordenada por hora, para pintar la línea de tiempo de
 * disponibilidad. Incluye solicitadas (con `status`) para que se distingan visualmente.
 * @returns {Array<{pauta:object, start:string|null, end:string|null, status:string}>}
 */
export function estudioSlotsForDay(pautas, date, excludeId = null) {
  return (pautas ?? [])
    .filter(
      (p) =>
        p.id !== excludeId &&
        !p.deleted_at &&
        p.lugar_tipo === 'estudio' &&
        p.pauta_date === date &&
        ['programada', 'realizada', 'solicitada'].includes(p.status),
    )
    .map((p) => {
      const w = studioWindow(p.salida)
      return { pauta: p, start: w?.start ?? null, end: w?.end ?? null, status: p.status }
    })
    .sort((a, b) => (a.start ?? '99:99').localeCompare(b.start ?? '99:99'))
}

// ─── Lotes por editor × formato (Edición rediseñada) ───────────────────────

/**
 * Matriz editor × formato de los LOTES de una pauta. Solo mira `es_lote`. La clave
 * `null` agrupa los lotes huérfanos (sin editor).
 * @param {Array} piezas — piezas de UNA pauta
 * @returns {{editorIds: Array<string|null>, byEditor: Map<string|null, Record<string, object>>}}
 */
export function lotesMatrix(piezas) {
  const byEditor = new Map()
  ;(piezas ?? [])
    .filter((pz) => pz.es_lote)
    .forEach((pz) => {
      const key = pz.editor_user_id ?? null
      if (!byEditor.has(key)) byEditor.set(key, {})
      byEditor.get(key)[pz.formato ?? 'null'] = pz
    })
  return { editorIds: [...byEditor.keys()], byEditor }
}

/** Lote de un editor en un formato, o null. */
export function loteFor(piezas, editorId, formato) {
  return (
    (piezas ?? []).find(
      (pz) =>
        pz.es_lote && (pz.editor_user_id ?? null) === (editorId ?? null) && pz.formato === formato,
    ) ?? null
  )
}

/**
 * Qué hacer con un lote al mover `cantidad` (asignadas) o `listas` en `delta`, respetando
 * los checks de BD (`cantidad >= 1`, `0 <= listas <= cantidad`) y el cupo `max` del formato
 * (salieron − asignadas a otros). `cantidad` que llega a 0 → se borra el lote. Devuelve el
 * delta efectivamente aplicado para que el Stepper pueda avisar si se recortó.
 * @param {{lote:object|null, key:'cantidad'|'listas', delta:number, max?:number}} p
 * @returns {{action:'insert'|'update'|'delete'|'noop', fields:object, applied:number}}
 */
export function planLoteChange({ lote, key, delta, max = Infinity }) {
  const d = Math.round(Number(delta)) || 0
  const cantidad = Number(lote?.cantidad) || 0
  const listas = Number(lote?.listas) || 0
  if (key === 'listas') {
    if (!lote) return { action: 'noop', fields: {}, applied: 0 }
    const next = Math.max(0, Math.min(cantidad, listas + d))
    if (next === listas) return { action: 'noop', fields: {}, applied: 0 }
    return { action: 'update', fields: { listas: next }, applied: next - listas }
  }
  // El cupo solo limita subidas; nunca se baja por debajo de lo ya entregado.
  const next = Math.max(listas, Math.min(cantidad + d, cantidad + Math.max(0, max)))
  if (next === cantidad) return { action: 'noop', fields: {}, applied: 0 }
  if (next <= 0) {
    if (!lote) return { action: 'noop', fields: {}, applied: 0 }
    return { action: 'delete', fields: {}, applied: -cantidad }
  }
  if (!lote) return { action: 'insert', fields: { cantidad: next, listas: 0 }, applied: next }
  return { action: 'update', fields: { cantidad: next }, applied: next - cantidad }
}

/** Un editor se puede quitar de una pauta solo si ninguno de sus lotes tiene entregas. */
export function editorRemovable(lotes) {
  return (lotes ?? []).every((l) => (Number(l?.listas) || 0) === 0)
}

// ─── Permisos por pauta (UI) ───────────────────────────────────────────────

/**
 * Qué puede hacer el usuario con UNA pauta. Centraliza lo que antes estaba repartido entre
 * `avEditMode` y condiciones sueltas en la tabla/modal. Espejo de las RLS (ver
 * ARQUITECTURA.md §Permisos): coordina manda en agenda; el brief lo corrige quien lo
 * solicitó (mientras siga solicitada), la jefa de esa línea o coordina; captura/edición
 * siguen `canEditPiezasForPauta`. Reagendar queda en coordina/gestión porque mueve el
 * estudio y los recursos de otras líneas.
 */
export function pautaPermissions({
  canCoordinate = false,
  canGestionPautas = false,
  canManage = false,
  userId = null,
  pauta,
  leadLineIds = [],
}) {
  if (!pauta) {
    return {
      canEditBrief: false,
      canApprove: false,
      canReagendar: false,
      canMarkRealizada: false,
      canEditPiezas: false,
      canSetFechaEntrega: false,
      canDelete: false,
      canRestore: false,
      canReopen: false,
    }
  }
  const isLead = Boolean(pauta.line_id) && (leadLineIds ?? []).includes(pauta.line_id)
  const isCreator = Boolean(userId) && pauta.created_by === userId
  const solicitada = pauta.status === 'solicitada'
  const deleted = Boolean(pauta.deleted_at)
  const canEditPiezas = canEditPiezasForPauta({
    canCoordinate,
    canGestionPautas,
    userId,
    pauta,
    leadLineIds,
  })
  return {
    canEditBrief: !deleted && (canCoordinate || isLead || (solicitada && isCreator && canManage)),
    canApprove: !deleted && canCoordinate && solicitada,
    canReagendar: !deleted && (canCoordinate || canGestionPautas) && pauta.status === 'programada',
    canMarkRealizada: !deleted && canCoordinate && pauta.status === 'programada',
    canEditPiezas: !deleted && canEditPiezas && ['programada', 'realizada'].includes(pauta.status),
    // Espejo de `av_pieza_puede_fijar_fecha`: coordina, gestión o jefa de la línea. Incluye
    // mover una fecha ya vencida.
    canSetFechaEntrega: !deleted && (canCoordinate || canGestionPautas || isLead),
    canDelete: !deleted && (canCoordinate || (solicitada && isCreator)),
    canRestore: deleted && canCoordinate,
    canReopen: !deleted && canCoordinate && pauta.status === 'declinada',
  }
}

/** Solicitudes enviadas que esperan aprobación (badge de la pestaña). */
export function pendingApprovalCount(pautas) {
  return (pautas ?? []).filter((p) => p.status === 'solicitada' && p.submitted && !p.deleted_at)
    .length
}

// ─── Vista Lista: filtros y orden ──────────────────────────────────────────

export const LIST_FILTERS = ['solicitadas', 'agendadas', 'realizadas', 'declinadas', 'papelera']
export const LIST_FILTER_LABELS = {
  solicitadas: 'Solicitadas',
  agendadas: 'Agendadas',
  realizadas: 'Realizadas',
  declinadas: 'Declinadas',
  papelera: 'Papelera',
}

const LIST_FILTER_STATUS = {
  solicitadas: 'solicitada',
  agendadas: 'programada',
  realizadas: 'realizada',
  declinadas: 'declinada',
}

/** true si la pauta pertenece al filtro de estado de la lista. 'papelera' = borradas. */
export function pautaMatchesList(pauta, filter) {
  if (filter === 'papelera') return Boolean(pauta.deleted_at)
  if (pauta.deleted_at) return false
  const status = LIST_FILTER_STATUS[filter]
  return status ? pauta.status === status : true
}

/**
 * Filtro secundario de la lista: recurso asignado y texto libre (cliente, tema, lugar,
 * nombre del solicitante o de un recurso).
 */
export function pautaMatchesQuery(
  pauta,
  {
    recursoId = null,
    editorId = null,
    formatGroup = null,
    piezasByPauta = null,
    query = '',
    usersById,
  } = {},
) {
  if (recursoId && !(pauta.recurso_ids ?? []).includes(recursoId)) return false
  if (formatGroup && !(pauta.formats ?? []).some((c) => formatGroupOf(c) === formatGroup)) {
    return false
  }
  if (editorId) {
    const lotes = piezasByPauta?.get(pauta.id) ?? []
    const ok = lotes.some(
      (pz) =>
        pz.status !== 'cancelado' &&
        pz.editor_user_id === editorId &&
        (!formatGroup || formatGroupOf(pz.formato ?? soloFormatoDe(pauta)) === formatGroup),
    )
    if (!ok) return false
  }
  const q = (query ?? '').trim().toLowerCase()
  if (!q) return true
  const hay = [
    pauta.client_name,
    pauta.tema,
    pauta.place,
    lugarLabel(pauta),
    requesterName(pauta, usersById),
    ...resourceNames(pauta, usersById),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return hay.includes(q)
}

/** Orden de la lista: agenda ascendente por fecha/hora; realizadas y papelera, descendente. */
export function sortForList(pautas, filter) {
  const sorted = sortAgenda(pautas)
  return filter === 'realizadas' || filter === 'papelera' || filter === 'declinadas'
    ? sorted.reverse()
    : sorted
}

// ─── Reagendamientos ───────────────────────────────────────────────────────

/** Historial de reagendados de una pauta, el más reciente primero. */
export function reagendamientosOf(pauta) {
  const raw = Array.isArray(pauta?.reagendamientos) ? pauta.reagendamientos : []
  return raw
    .filter((e) => e && typeof e === 'object')
    .map((e) => ({
      from_date: e.from_date ?? null,
      from_salida: e.from_salida ?? null,
      to_date: e.to_date ?? null,
      to_salida: e.to_salida ?? null,
      at: e.at ?? null,
      by: e.by ?? null,
    }))
    .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
}

/** 'Reagendada desde 12 oct 10:00 AM · por Ana · 05 oct' */
export function formatReagendamiento(entry, usersById) {
  const from = `${formatDayShort(entry.from_date)}${entry.from_salida ? ` ${formatTime12(entry.from_salida)}` : ''}`
  const u = entry.by ? usersById?.get(entry.by) : null
  const by = u ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() : null
  const at = entry.at ? formatDayShort(String(entry.at).slice(0, 10)) : null
  return [`Reagendada desde ${from}`, by && `por ${by}`, at].filter(Boolean).join(' · ')
}

// ─── Rankings y pendientes (vista Rendimiento) ─────────────────────────────

/**
 * Ranking de Fotos por persona a partir de `aggregateResourcePerformance`. Sin filas en 0.
 * @returns {Array<{id:string, name:string, capturadas:number, editadas:number, estimado:boolean}>}
 */
export function rankingFotos(perf) {
  return (perf ?? [])
    .map((r) => ({
      id: r.id,
      name: r.name,
      capturadas: r.grabaFoto,
      editadas: r.editaFoto,
      estimado: Boolean(r.grabaEstimado && r.grabaFoto > 0),
    }))
    .filter((r) => r.capturadas + r.editadas > 0)
    .sort((a, b) => b.capturadas + b.editadas - (a.capturadas + a.editadas))
}

/**
 * Ranking de Videos (4K + Reel) por persona. `editadas` incluye las piezas de CNP de
 * audiovisual (`editaCnp`); `capturadas` incluye lo sin desglosar (pautas legacy), marcado
 * como estimado. `desglose` deja ver de dónde sale cada número.
 */
export function rankingVideos(perf) {
  return (perf ?? [])
    .map((r) => ({
      id: r.id,
      name: r.name,
      capturadas: r.grabaAv + r.grabaSinDesglose,
      editadas: r.editaAv + r.editaCnp + r.editaOtro,
      estimado: Boolean(r.grabaEstimado && r.grabaAv + r.grabaSinDesglose > 0),
      desglose: {
        video4k: { capturadas: r.grabaV, editadas: r.editaV },
        reel: { capturadas: r.grabaR, editadas: r.editaR },
        cnp: r.editaCnp,
        sinDesglose: { capturadas: r.grabaSinDesglose, editadas: r.editaOtro },
      },
    }))
    .filter((r) => r.capturadas + r.editadas > 0)
    .sort((a, b) => b.capturadas + b.editadas - (a.capturadas + a.editadas))
}

/**
 * Piezas PENDIENTES por editar, por línea y por formato, de las pautas confirmadas
 * ('programada'|'realizada', no borradas). Pendiente de un formato = salieron − listas (de
 * lotes y, en pautas viejas, de filas sueltas), nunca negativo. Las pautas sin desglose por
 * formato aportan `piezas_totales − piezas_editadas` a `sinDesglose`.
 * `porPauta` permite filtrar la lista a las pautas que aportan a una celda.
 * @returns {{porLinea: Array<{lineId:string, name:string, V:number, R:number, F:number,
 *   sinDesglose:number, total:number}>, porPauta: Map<string, {V:number,R:number,F:number,sinDesglose:number}>}}
 */
export function pendientesPorEditar(pautas, piezasByPauta, lines, generalLineId = null) {
  const porLinea = new Map()
  const porPauta = new Map()
  ;(pautas ?? []).forEach((p) => {
    if (p.deleted_at || !['programada', 'realizada'].includes(p.status)) return
    const pend = pendientePauta(p, piezasByPauta?.get(p.id))
    const total = pend.V + pend.R + pend.F + pend.sinDesglose
    if (total === 0) return
    porPauta.set(p.id, pend)
    const lineId = p.line_id ?? generalLineId
    if (!lineId) return
    if (!porLinea.has(lineId)) {
      const line = (lines ?? []).find((l) => l.id === lineId)
      porLinea.set(lineId, {
        lineId,
        name: line?.name ?? 'Sin línea',
        ...emptyPendiente(),
        total: 0,
      })
    }
    const entry = porLinea.get(lineId)
    entry.V += pend.V
    entry.R += pend.R
    entry.F += pend.F
    entry.sinDesglose += pend.sinDesglose
    entry.total += total
  })
  return { porLinea: [...porLinea.values()].sort((a, b) => b.total - a.total), porPauta }
}

const emptyPendiente = () => ({ V: 0, R: 0, F: 0, sinDesglose: 0 })

/**
 * Piezas pendientes de UNA pauta por formato (salieron − listas, nunca negativo); sin
 * desglose por formato aporta `piezas_totales − piezas_editadas` a `sinDesglose`.
 * @returns {{V:number, R:number, F:number, sinDesglose:number}}
 */
export function pendientePauta(pauta, piezas) {
  const pend = emptyPendiente()
  const vivas = (piezas ?? []).filter((pz) => pz.status !== 'cancelado')
  if (hasFormatoBreakdown(pauta)) {
    Object.entries(piezasPorFormato(pauta)).forEach(([code, { salieron }]) => {
      const listas = vivas
        .filter((pz) => pz.formato === code)
        .reduce((sum, pz) => sum + piezaListas(pz), 0)
      pend[code] = Math.max(0, salieron - listas)
    })
  } else {
    pend.sinDesglose = Math.max(
      0,
      (Number(pauta.piezas_totales) || 0) - (Number(pauta.piezas_editadas) || 0),
    )
  }
  return pend
}

/**
 * Resumen del panel "piezas atrasadas": cuántas piezas faltan por formato y por cliente,
 * sumando las pautas atrasadas (por formato) y los CNP audiovisuales abiertos (`cnp` aparte:
 * un CNP no guarda formato). Un CNP con varias marcas se atribuye a la primera. Solo entran
 * clientes con algo pendiente, de mayor a menor.
 * @returns {{porFormato:{V:number,R:number,F:number,sinDesglose:number,cnp:number,total:number},
 *   porCliente:Array<{key:string,name:string,V:number,R:number,F:number,sinDesglose:number,cnp:number,total:number}>}}
 */
export function resumenPendientesAtrasados(pautas, piezasByPauta, cnps, clientsById) {
  const porFormato = { ...emptyPendiente(), cnp: 0, total: 0 }
  const clientes = new Map()
  const entryFor = (key, name) => {
    if (!clientes.has(key)) clientes.set(key, { key, name, ...emptyPendiente(), cnp: 0, total: 0 })
    return clientes.get(key)
  }
  const add = (entry, field, n) => {
    if (n <= 0) return
    entry[field] += n
    entry.total += n
    porFormato[field] += n
    porFormato.total += n
  }
  ;(pautas ?? []).forEach((p) => {
    const pend = pendientePauta(p, piezasByPauta?.get(p.id))
    const entry = entryFor(
      p.client_id ?? p.client_name ?? 'sin-cliente',
      p.client_name ?? 'Sin cliente',
    )
    ;['V', 'R', 'F', 'sinDesglose'].forEach((f) => add(entry, f, pend[f]))
  })
  ;(cnps ?? []).forEach((c) => {
    const pendientes = cnpPieceCount(c) - cnpPiecesDelivered(c)
    const id = clientIdsOf(c)[0]
    const entry = entryFor(id ?? 'sin-cliente', (id && clientsById?.get(id)?.name) || 'Sin cliente')
    add(entry, 'cnp', pendientes)
  })
  return {
    porFormato,
    porCliente: [...clientes.values()].filter((e) => e.total > 0).sort((a, b) => b.total - a.total),
  }
}

/**
 * true si la pauta aporta pendiente al filtro `{lineId, formato}` ('V'|'R'|'F'|'sinDesglose'|
 * null = cualquier formato). `lineId` null = cualquier línea.
 */
export function pautaMatchesPendiente(
  pauta,
  porPauta,
  { lineId = null, formato = null } = {},
  generalLineId = null,
) {
  const pend = porPauta?.get(pauta.id)
  if (!pend) return false
  if (lineId && (pauta.line_id ?? generalLineId) !== lineId) return false
  if (!formato) return true
  return (pend[formato] ?? 0) > 0
}

// ─── Semana, alertas y ocupación (vista Semana) ────────────────────────────

const CONFIRMADAS = ['programada', 'realizada']
const ACTIVAS = ['solicitada', 'programada', 'realizada']
/** Jornada del estudio para la barra de ocupación: bloques de 2h entre 08:00 y 18:00. */
export const STUDIO_DAY_START = 8
export const STUDIO_DAY_END = 18
/** Días que una pauta realizada puede tener piezas sin editar antes de marcarse atrasada. */
export const PIEZAS_ATRASO_DIAS = 7
/** Antigüedad máxima de una pauta realizada para avisar que le falta la fecha de entrega. */
export const FECHA_ENTREGA_AVISO_DIAS = 45

function addDays(iso, n) {
  const d = parseISODate(iso)
  d.setDate(d.getDate() + n)
  return isoDateKey(d)
}

function diffDays(fromIso, toIso) {
  return Math.round((parseISODate(toIso) - parseISODate(fromIso)) / 86400000)
}

/** Semana (lunes a domingo) que contiene `date` (Date o 'YYYY-MM-DD'). */
export function weekRange(date) {
  const d = typeof date === 'string' ? parseISODate(date) : startOfDay(date)
  const dow = (d.getDay() + 6) % 7 // lunes = 0
  d.setDate(d.getDate() - dow)
  const start = isoDateKey(d)
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  return { start, end: days[6], days }
}

/** Pautas activas (no borradas) con fecha dentro del rango de la semana. */
export function pautasInWeek(pautas, range) {
  return (pautas ?? []).filter(
    (p) =>
      !p.deleted_at &&
      ACTIVAS.includes(p.status) &&
      p.pauta_date &&
      p.pauta_date >= range.start &&
      p.pauta_date <= range.end,
  )
}

/** Map 'YYYY-MM-DD' → pautas de ese día ordenadas por salida. */
export function groupByDay(pautas) {
  const out = new Map()
  sortAgenda(pautas ?? []).forEach((p) => {
    if (!p.pauta_date) return
    if (!out.has(p.pauta_date)) out.set(p.pauta_date, [])
    out.get(p.pauta_date).push(p)
  })
  return out
}

/** Formato único de la pauta (si solo marca uno); sirve para piezas sin `formato`. */
function soloFormatoDe(pauta) {
  return (pauta.formats ?? []).length === 1 ? pauta.formats[0] : null
}

/**
 * Σ salieron / Σ listas de una pauta a partir de `piezas_por_formato` y sus lotes, más el
 * desglose por grupo (`av` = Video + Reel, `foto`). Las listas sin formato conocido solo
 * entran al total.
 */
function capturaYEdicion(pauta, piezas) {
  const breakdown = piezasPorFormato(pauta)
  const porGrupo = { av: { salieron: 0, listas: 0 }, foto: { salieron: 0, listas: 0 } }
  let salieron = 0
  Object.entries(breakdown).forEach(([code, e]) => {
    salieron += e.salieron
    const g = formatGroupOf(code)
    if (g) porGrupo[g].salieron += e.salieron
  })
  const solo = soloFormatoDe(pauta)
  let listas = 0
  ;(piezas ?? [])
    .filter((pz) => pz.status !== 'cancelado')
    .forEach((pz) => {
      const n = piezaListas(pz)
      listas += n
      const g = formatGroupOf(pz.formato ?? solo)
      if (g) porGrupo[g].listas += n
    })
  return { salieron, listas, porGrupo }
}

/**
 * Estado "humano" de una pauta para la tarjeta de la semana:
 *  aprobar (solicitada) · sin_captura (confirmada sin nada registrado) · capturada (hay
 *  captura, nada editado) · editando (parcial) · lista (todo editado).
 * @returns {{kind:string, label:string, pct:number|null, salieron:number, listas:number}}
 */
export function pautaEstadoResumen(pauta, piezas) {
  if (pauta.status === 'solicitada') {
    return { kind: 'aprobar', label: 'Por aprobar', pct: null, salieron: 0, listas: 0 }
  }
  if (pauta.status === 'declinada') {
    return { kind: 'declinada', label: 'Declinada', pct: null, salieron: 0, listas: 0 }
  }
  const { salieron, listas } = capturaYEdicion(pauta, piezas)
  if (salieron === 0) {
    return { kind: 'sin_captura', label: 'Sin captura', pct: null, salieron, listas }
  }
  const pct = Math.min(100, Math.round((listas / salieron) * 100))
  if (listas === 0)
    return { kind: 'capturada', label: `${salieron} capturadas`, pct: 0, salieron, listas }
  if (listas >= salieron)
    return { kind: 'lista', label: 'Todo editado', pct: 100, salieron, listas }
  return { kind: 'editando', label: `${listas}/${salieron} editadas`, pct, salieron, listas }
}

// ─── Fecha de entrega de las piezas (lotes de av_pauta_piezas) ─────────────

/** Lotes con `fecha_entrega` (null = lote anterior a la regla de plazo). */
export function lotesConFecha(piezas) {
  return (piezas ?? []).filter((l) => l.es_lote && l.fecha_entrega && l.status !== 'cancelado')
}

/** Lotes sin fecha de entrega que aún tienen unidades por editar (donde la fecha hace falta). */
export function lotesSinFechaPendientes(piezas) {
  return (piezas ?? []).filter(
    (l) =>
      l.es_lote &&
      !l.fecha_entrega &&
      l.status !== 'cancelado' &&
      (Number(l.listas) || 0) < (Number(l.cantidad) || 0),
  )
}

/**
 * Resumen de la fecha de entrega de una pauta para la UI (un solo campo por pauta).
 * `fecha`: la común a todos los lotes con fecha (null si no hay o difieren → `mixta`).
 * `vencida`: algún lote ya venció (solo informativo: se puede mover). `sinFecha`: lotes
 * sin fecha.
 */
export function fechaEntregaInfo(piezas, hoy) {
  const lotes = (piezas ?? []).filter((l) => l.es_lote && l.status !== 'cancelado')
  const conFecha = lotes.filter((l) => l.fecha_entrega)
  const fechas = [...new Set(conFecha.map((l) => l.fecha_entrega))]
  return {
    tieneLotes: lotes.length > 0,
    fecha: fechas.length === 1 ? fechas[0] : null,
    mixta: fechas.length > 1,
    vencida: conFecha.some((l) => l.fecha_entrega < hoy),
    sinFecha: lotes.length - conFecha.length,
  }
}

/** Una fecha de entrega vencida (anterior a hoy). Informativo: no bloquea moverla. */
export function fechaEntregaVencida(fecha, hoy) {
  return Boolean(fecha) && fecha < hoy
}

/**
 * Cosas que necesitan acción hoy. Todas derivadas de datos existentes, nada que marcar:
 *  - porAprobar: solicitadas enviadas.
 *  - sinCaptura: confirmadas con fecha pasada (hasta ayer) y sin captura registrada.
 *  - grillaIncumple: programadas futuras cuya grilla ya venció sin entregarse.
 *  - piezasAtrasadas: realizadas hace > PIEZAS_ATRASO_DIAS con piezas pendientes.
 *  - sinFechaEntrega: realizadas con lotes de edición sin fecha de entrega y piezas por editar
 *    (solo las que quien mira puede fijar: opción `puedeFijarFecha`; de los últimos
 *    FECHA_ENTREGA_AVISO_DIAS días, no del histórico).
 *  - cnpPendientes: CNP audiovisuales sin terminar (los `cnps` ya vienen filtrados por línea
 *    por quien llama, igual que las pautas), por fecha de entrega y los sin fecha al final.
 */
export function alertas(
  pautas,
  piezasByPauta,
  today = new Date(),
  { cnps = [], puedeFijarFecha = () => true } = {},
) {
  const hoy = typeof today === 'string' ? today : isoDateKey(today)
  const activas = (pautas ?? []).filter((p) => !p.deleted_at)
  const porAprobar = activas.filter((p) => p.status === 'solicitada' && p.submitted)
  const sinCaptura = activas.filter((p) => {
    if (!CONFIRMADAS.includes(p.status) || !p.pauta_date || p.pauta_date >= hoy) return false
    return capturaYEdicion(p, piezasByPauta?.get(p.id)).salieron === 0
  })
  // La grilla debe estar 2 días antes de la pauta (misma regla que grillaStatus); aquí
  // interesa avisar ANTES de la pauta, cuando el plazo ya venció y aún se puede corregir.
  const grillaIncumple = activas.filter(
    (p) =>
      p.status === 'programada' &&
      p.pauta_date &&
      p.pauta_date >= hoy &&
      !p.grilla_delivered_at &&
      !(p.link && String(p.link).trim()) &&
      addDays(p.pauta_date, -2) < hoy,
  )
  const piezasAtrasadas = activas.filter((p) => {
    if (p.status !== 'realizada' || !p.pauta_date) return false
    // Con fecha de entrega en algún lote, manda ella: atrasada si algún lote ya vencido
    // tiene menos listas que asignadas. Sin ninguna fecha (lotes anteriores a la regla), la
    // regla de PIEZAS_ATRASO_DIAS.
    const conFecha = lotesConFecha(piezasByPauta?.get(p.id))
    if (conFecha.length > 0) {
      return conFecha.some(
        (l) => l.fecha_entrega < hoy && (Number(l.listas) || 0) < (Number(l.cantidad) || 0),
      )
    }
    if (diffDays(p.pauta_date, hoy) <= PIEZAS_ATRASO_DIAS) return false
    const { salieron, listas } = capturaYEdicion(p, piezasByPauta?.get(p.id))
    return salieron > listas
  })
  const sinFechaEntrega = activas
    .filter(
      (p) =>
        p.status === 'realizada' &&
        p.pauta_date &&
        diffDays(p.pauta_date, hoy) <= FECHA_ENTREGA_AVISO_DIAS &&
        puedeFijarFecha(p) &&
        lotesSinFechaPendientes(piezasByPauta?.get(p.id)).length > 0,
    )
    .sort((a, b) => (a.pauta_date ?? '').localeCompare(b.pauta_date ?? ''))
  const cnpPendientes = (cnps ?? [])
    .filter((c) => !c.deleted_at && c.is_audiovisual && !isClosed(c))
    .sort((a, b) => (a.due_date ?? '9999-99-99').localeCompare(b.due_date ?? '9999-99-99'))
  return {
    porAprobar,
    sinCaptura,
    grillaIncumple,
    piezasAtrasadas,
    sinFechaEntrega,
    cnpPendientes,
    total:
      porAprobar.length +
      sinCaptura.length +
      grillaIncumple.length +
      piezasAtrasadas.length +
      sinFechaEntrega.length +
      cnpPendientes.length,
  }
}

/**
 * Ocupación del estudio en un día: bloques de STUDIO_WINDOW_HOURS entre STUDIO_DAY_START y
 * STUDIO_DAY_END, cada uno con la pauta confirmada que lo ocupa (o null).
 */
export function ocupacionEstudio(pautas, date) {
  const slots = estudioSlotsForDay(pautas, date).filter((s) => CONFIRMADAS.includes(s.status))
  const bloques = []
  for (let h = STUDIO_DAY_START; h < STUDIO_DAY_END; h += STUDIO_WINDOW_HOURS) {
    const start = `${pad(h)}:00`
    const end = `${pad(Math.min(24, h + STUDIO_WINDOW_HOURS))}:00`
    const hit = slots.find((s) => s.start && timeRangesOverlap(start, end, s.start, s.end))
    bloques.push({ start, end, pauta: hit?.pauta ?? null })
  }
  const ocupados = bloques.filter((b) => b.pauta).length
  return { bloques, ocupados, pct: Math.round((ocupados / bloques.length) * 100) }
}

/** % de bloques del estudio usados en los días hábiles (lun–sáb) de un mes. */
export function ocupacionEstudioMes(pautas, year, month) {
  const dias = new Date(year, month, 0).getDate()
  let total = 0
  let ocupados = 0
  for (let d = 1; d <= dias; d++) {
    const date = new Date(year, month - 1, d)
    if (date.getDay() === 0) continue
    const { bloques, ocupados: o } = ocupacionEstudio(pautas, isoDateKey(date))
    total += bloques.length
    ocupados += o
  }
  return total ? Math.round((ocupados / total) * 100) : 0
}

/**
 * Salidas confirmadas por recurso en la semana, marcando si algún día llega al límite. Las
 * pautas de una misma sesión (varias cuentas de un grupo en una sola grabación) cuentan como
 * una, así que `count` y `porDia` son salidas distintas, no filas — ver `sesionKey`.
 */
export function cargaRecursos(pautas, range, usersById) {
  const semana = pautasInWeek(pautas, range).filter((p) => CONFIRMADAS.includes(p.status))
  const acc = new Map()
  semana.forEach((p) => {
    ;(p.recurso_ids ?? []).forEach((id) => {
      if (!acc.has(id))
        acc.set(id, { id, name: editorLabel(id, usersById), salidas: new Set(), porDiaSet: {} })
      const e = acc.get(id)
      e.salidas.add(sesionKey(p))
      e.porDiaSet[p.pauta_date] = e.porDiaSet[p.pauta_date] ?? new Set()
      e.porDiaSet[p.pauta_date].add(sesionKey(p))
    })
  })
  return [...acc.values()]
    .map(({ salidas, porDiaSet, ...e }) => {
      const porDia = Object.fromEntries(
        Object.entries(porDiaSet).map(([date, set]) => [date, set.size]),
      )
      return {
        ...e,
        count: salidas.size,
        porDia,
        sobrecargado: Object.values(porDia).some((n) => n >= RESOURCE_DAILY_LIMIT),
      }
    })
    .sort((a, b) => b.count - a.count)
}

// ─── Solicitar en 3 pasos: huecos sugeridos y mis solicitudes ──────────────

/** Próximos `n` días hábiles (lun–sáb) desde mañana. */
export function diasHabiles(from = new Date(), n = 10) {
  const out = []
  let iso = addDays(isoDateKey(typeof from === 'string' ? parseISODate(from) : from), 1)
  while (out.length < n) {
    if (parseISODate(iso).getDay() !== 0) out.push(iso)
    iso = addDays(iso, 1)
  }
  return out
}

/**
 * Horas candidatas (cada 30 min, 08:00–17:00) para una pauta en `date`, con su estado:
 *  - estudio: 'ocupado' si choca con una confirmada de otro cliente; 'aviso' si choca con
 *    una solicitud pendiente o con una confirmada sin hora; 'libre' si no.
 *  - locación: 'aviso' si todos los recursos de audiovisual ya tienen RESOURCE_DAILY_LIMIT
 *    salidas ese día (`contarSalidas`: un grupo de cuentas en una grabación es una sola
 *    salida); 'libre' si no (no se reserva nada).
 */
export function sugerirHuecos(
  pautas,
  date,
  { clientId = null, lugarTipo = 'locacion', recursoIds = [] } = {},
) {
  const horas = []
  for (let m = STUDIO_DAY_START * 60; m <= 17 * 60; m += 30)
    horas.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`)
  if (!date) return horas.map((hora) => ({ hora, estado: 'libre', motivo: null }))
  const delDia = (pautas ?? []).filter(
    (p) => !p.deleted_at && p.pauta_date === date && CONFIRMADAS.includes(p.status),
  )
  const saturado =
    recursoIds.length > 0 &&
    recursoIds.every(
      (id) =>
        contarSalidas(delDia.filter((p) => (p.recurso_ids ?? []).includes(id))) >=
        RESOURCE_DAILY_LIMIT,
    )
  return horas.map((hora) => {
    if (lugarTipo === 'estudio') {
      const { blocking, warnings } = estudioConflicts(pautas, { date, salida: hora, clientId })
      if (blocking.length)
        return { hora, estado: 'ocupado', motivo: blocking[0].pauta.client_name || 'otra pauta' }
      if (warnings.length)
        return {
          hora,
          estado: 'aviso',
          motivo:
            warnings[0].kind === 'solicitada'
              ? `solicitud de ${warnings[0].pauta.client_name || 'otra línea'}`
              : 'pauta sin hora en el estudio',
        }
      return { hora, estado: 'libre', motivo: null }
    }
    return saturado
      ? { hora, estado: 'aviso', motivo: 'todos los recursos ya tienen pautas ese día' }
      : { hora, estado: 'libre', motivo: null }
  })
}

/** Pautas que pidió `userId`, no borradas, más recientes primero. */
export function misSolicitudes(pautas, userId) {
  if (!userId) return []
  return (pautas ?? [])
    .filter((p) => p.created_by === userId && !p.deleted_at)
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
}

/** Mini-timeline Solicitada → Agendada → Realizada (o Declinada) con la fecha de cada hito. */
export function hitosPauta(pauta) {
  const creada = pauta.created_at ? String(pauta.created_at).slice(0, 10) : null
  if (pauta.status === 'declinada') {
    return [
      { key: 'solicitada', label: 'Solicitada', date: creada, done: true },
      { key: 'declinada', label: 'Declinada', date: null, done: true },
    ]
  }
  const agendada = ['programada', 'realizada'].includes(pauta.status)
  const realizada = pauta.status === 'realizada'
  return [
    { key: 'solicitada', label: 'Solicitada', date: creada, done: true },
    {
      key: 'agendada',
      label: 'Agendada',
      date: agendada ? pauta.pauta_date : null,
      done: agendada,
    },
    {
      key: 'realizada',
      label: 'Realizada',
      date: realizada ? pauta.pauta_date : null,
      done: realizada,
    },
  ]
}

// ─── Mi trabajo (recursos) ─────────────────────────────────────────────────

/**
 * Lo que un recurso tiene que hacer: pautas de hoy y próximas donde es recurso, lotes
 * propios con piezas por entregar, y un resumen para la cabecera.
 */
export function miTrabajo(pautas, piezas, userId, today = new Date()) {
  const hoy = typeof today === 'string' ? today : isoDateKey(today)
  const { start, end } = weekRange(hoy)
  const mias = sortAgenda(
    (pautas ?? []).filter(
      (p) =>
        !p.deleted_at && CONFIRMADAS.includes(p.status) && (p.recurso_ids ?? []).includes(userId),
    ),
  )
  const hoyList = mias.filter((p) => p.pauta_date === hoy)
  const proximas = mias.filter((p) => p.pauta_date && p.pauta_date > hoy)
  const pasadasSinCaptura = mias.filter(
    (p) =>
      p.pauta_date &&
      p.pauta_date < hoy &&
      Object.values(grabacionPorFormato(p)).every((r) => Object.keys(r).length === 0),
  )
  const byPauta = new Map((pautas ?? []).map((p) => [p.id, p]))
  const porEditar = (piezas ?? [])
    .filter(
      (pz) =>
        pz.es_lote &&
        pz.editor_user_id === userId &&
        (Number(pz.listas) || 0) < (Number(pz.cantidad) || 0) &&
        byPauta.get(pz.pauta_id) &&
        !byPauta.get(pz.pauta_id).deleted_at,
    )
    .map((lote) => ({ lote, pauta: byPauta.get(lote.pauta_id) }))
    .sort((a, b) => agendaSortKey(a.pauta).localeCompare(agendaSortKey(b.pauta)))
  // Lo ya entregado, lo más reciente primero: así se puede revisar o deshacer un "todo listo".
  const entregadas = (piezas ?? [])
    .filter(
      (pz) =>
        pz.es_lote &&
        pz.editor_user_id === userId &&
        (Number(pz.cantidad) || 0) > 0 &&
        (Number(pz.listas) || 0) >= (Number(pz.cantidad) || 0) &&
        byPauta.get(pz.pauta_id) &&
        !byPauta.get(pz.pauta_id).deleted_at,
    )
    .map((lote) => ({ lote, pauta: byPauta.get(lote.pauta_id) }))
    .sort((a, b) => agendaSortKey(b.pauta).localeCompare(agendaSortKey(a.pauta)))
  const pendientes = porEditar.reduce(
    (s, { lote }) => s + ((Number(lote.cantidad) || 0) - (Number(lote.listas) || 0)),
    0,
  )
  return {
    hoy: hoyList,
    proximas,
    pasadasSinCaptura,
    porEditar,
    entregadas,
    resumen: {
      pautasSemana: mias.filter((p) => p.pauta_date >= start && p.pauta_date <= end).length,
      pendientes,
    },
  }
}

/**
 * Formatos con cupo por asignar (salieron − asignadas > 0) en pautas donde `canTake(pauta)`
 * autoriza a insertar un lote. Devuelve una fila por (pauta, formato).
 */
export function disponiblesParaTomar(pautas, piezasByPauta, canTake) {
  const out = []
  ;(pautas ?? []).forEach((p) => {
    if (p.deleted_at || !CONFIRMADAS.includes(p.status) || !canTake(p)) return
    const breakdown = piezasPorFormato(p)
    const lotes = (piezasByPauta?.get(p.id) ?? []).filter((pz) => pz.es_lote)
    Object.entries(breakdown).forEach(([formato, { salieron }]) => {
      const asignadas = lotes
        .filter((l) => l.formato === formato)
        .reduce((s, l) => s + (Number(l.cantidad) || 0), 0)
      const faltan = salieron - asignadas
      if (faltan > 0) out.push({ pauta: p, formato, faltan })
    })
  })
  return out
}

// ─── Datos: resumen del mes ────────────────────────────────────────────────

/**
 * Conclusiones del mes: % editado, capturadas, editadas, pautas realizadas/solicitadas y
 * ocupación del estudio. `pautas` ya acotadas al alcance (línea) pero NO al mes.
 */
export function resumenMes(pautas, piezasByPauta, { year, month }) {
  const delMes = (pautas ?? []).filter(
    (p) => !p.deleted_at && p.pauta_date && isoMonth(p.pauta_date) === `${year}-${pad(month)}`,
  )
  let capturadas = 0
  let editadas = 0
  let capturadasVideo = 0
  let editadasVideo = 0
  let capturadasFoto = 0
  let editadasFoto = 0
  delMes
    .filter((p) => CONFIRMADAS.includes(p.status))
    .forEach((p) => {
      const { salieron, listas, porGrupo } = capturaYEdicion(p, piezasByPauta?.get(p.id))
      capturadas += salieron
      editadas += Math.min(salieron, listas)
      capturadasVideo += porGrupo.av.salieron
      editadasVideo += Math.min(porGrupo.av.salieron, porGrupo.av.listas)
      capturadasFoto += porGrupo.foto.salieron
      editadasFoto += Math.min(porGrupo.foto.salieron, porGrupo.foto.listas)
    })
  return {
    capturadasVideo,
    editadasVideo,
    capturadasFoto,
    editadasFoto,
    pctEditado: capturadas ? Math.round((editadas / capturadas) * 100) : null,
    capturadas,
    editadas,
    pendientes: capturadas - editadas,
    realizadas: delMes.filter((p) => p.status === 'realizada').length,
    programadas: delMes.filter((p) => p.status === 'programada').length,
    solicitadas: (pautas ?? []).filter((p) => !p.deleted_at && p.status === 'solicitada').length,
    ocupacionEstudio: ocupacionEstudioMes(pautas, year, month),
  }
}

function isoMonth(iso) {
  return String(iso).slice(0, 7)
}

/**
 * Pautas por semana de una persona en un mes: semanas lunes–domingo que tocan el mes, con
 * SALIDAS distintas confirmadas (programada/realizada) según `pauta_date` — las cuentas de un
 * grupo grabadas en una sola salida comparten `sesion_id` y cuentan una vez (`sesionKey`).
 * `capturo`: está en `recurso_ids` o en el reparto de grabación; `edito`: tiene un lote no
 * cancelado. No hay fecha de edición, así que la semana es la de la pauta. `total` = salidas
 * donde participó.
 * @returns {Array<{start:string,end:string,total:number,capturo:number,edito:number}>}
 */
export function pautasPorSemanaPersona(pautas, piezasByPauta, personId, { year, month }) {
  const prefix = `${year}-${pad(month)}`
  const last = new Date(year, month, 0).getDate()
  const semanas = []
  const seen = new Set()
  for (let d = 1; d <= last; d++) {
    const r = weekRange(`${prefix}-${pad(d)}`)
    if (!seen.has(r.start)) {
      seen.add(r.start)
      semanas.push({
        start: r.start,
        end: r.end,
        totalSet: new Set(),
        capturoSet: new Set(),
        editoSet: new Set(),
      })
    }
  }
  ;(pautas ?? []).forEach((p) => {
    if (p.deleted_at || !CONFIRMADAS.includes(p.status) || !p.pauta_date) return
    if (isoMonth(p.pauta_date) !== prefix) return
    const sem = semanas.find((s) => p.pauta_date >= s.start && p.pauta_date <= s.end)
    if (!sem) return
    const capturo =
      (p.recurso_ids ?? []).includes(personId) ||
      FORMAT_KEYS.some((code) => personId in (grabacionPorFormato(p)[code] ?? {}))
    const edito = (piezasByPauta?.get(p.id) ?? []).some(
      (pz) => pz.status !== 'cancelado' && pz.editor_user_id === personId,
    )
    const key = sesionKey(p)
    if (capturo) sem.capturoSet.add(key)
    if (edito) sem.editoSet.add(key)
    if (capturo || edito) sem.totalSet.add(key)
  })
  return semanas.map(({ totalSet, capturoSet, editoSet, ...s }) => ({
    ...s,
    total: totalSet.size,
    capturo: capturoSet.size,
    edito: editoSet.size,
  }))
}

// ─── Generador de agenda para WhatsApp ─────────────────────────────────────

/** 'YYYY-MM-DD' local, mismo formato que `pauta_date` — comparable lexicográficamente. */
export function isoDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function attendeeNames(pauta, usersById) {
  return (pauta.attendee_ids ?? [])
    .map((id) => usersById?.get(id))
    .filter(Boolean)
    .map((u) => `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim())
    .filter(Boolean)
}

function pautaLine(pauta, usersById) {
  const codes = formatCodes(pauta) || '—'
  const recs = resourceNames(pauta, usersById)
  const rec = recs.length ? recs.join(', ') : 'sin asignar'
  let head = `⏩ - ${(pauta.client_name || 'SIN CLIENTE').toUpperCase()} (${codes}: ${rec.toUpperCase()})`
  if (pauta.tema) head += ` ${pauta.tema.toUpperCase()}`
  const attendees = attendeeNames(pauta, usersById)
  if (attendees.length) head += ` ASISTE ${attendees.join(', ').toUpperCase()}`
  const times =
    pauta.salida || pauta.llegada
      ? `⏱️ SALIDA: ${formatTime12(pauta.salida) || '—'} / PAUTA: ${formatTime12(pauta.llegada) || '—'}`
      : '⏱️ POR DEFINIR'
  const place = `📍 ${(pauta.place || 'POR DEFINIR').toUpperCase()}`
  return `${head}\n${times}\n${place}`
}

/**
 * Genera el texto de agenda semanal para copiar a WhatsApp: pautas 'programada'
 * agrupadas por fecha, resumen por línea y sección de "por agendar" (sin fecha).
 * Los días con fecha ya pasada (anteriores a hoy) se omiten: la agenda es para lo
 * que viene, no para lo que ya ocurrió.
 * @param {Array} pautas          en el alcance activo (ya filtradas por línea si aplica)
 * @param {Array<{id:string,name:string}>} lines  líneas a resumir en "Pautas por Team"
 * @param {Map<string,object>} usersById
 * @param {Date} today
 * @returns {string}
 */
export function generateAgendaText(
  pautas,
  lines,
  usersById,
  today = new Date(),
  generalLineId = null,
) {
  const todayKey = isoDateKey(today)
  const programadas = pautas.filter((p) => p.status === 'programada')
  const dated = programadas.filter((p) => p.pauta_date && p.pauta_date >= todayKey)
  const undated = programadas.filter((p) => !p.pauta_date)

  const byDate = new Map()
  dated.forEach((p) => {
    if (!byDate.has(p.pauta_date)) byDate.set(p.pauta_date, [])
    byDate.get(p.pauta_date).push(p)
  })
  const dates = [...byDate.keys()].sort()

  let out = ''
  dates.forEach((dateKey) => {
    const d = parseISODate(dateKey)
    const items = [...byDate.get(dateKey)].sort((a, b) =>
      (a.salida || '').localeCompare(b.salida || ''),
    )
    out += `${DAYNAMES[d.getDay()]} ${d.getDate()} ${MON3[d.getMonth()]}\n`
    items.forEach((p) => {
      out += pautaLine(p, usersById) + '\n'
    })
    out += `TOTAL DE PAUTAS: ${items.length}\n\n`
  })
  if (!dates.length) out += '(Sin pautas agendadas con fecha en este alcance)\n\n'

  out += '⏩ Pautas por Team\n'
  lines.forEach((l) => {
    // Fallback a la línea general para las pautas de cuentas sin línea (ver pautasInScope).
    const agendadas = dated.filter((p) => (p.line_id ?? generalLineId) === l.id).length
    const porAgendar = undated.filter((p) => (p.line_id ?? generalLineId) === l.id).length
    out += `🔵 - ${l.name.toUpperCase()}: ${agendadas}${porAgendar ? ` Y ${porAgendar} P.A` : ''}\n`
  })
  out += `⏩ TOTAL DE PAUTAS: ${dated.length + undated.length}\n`

  if (undated.length) {
    out += '\n⏳ POR AGENDAR\n'
    undated.forEach((p) => {
      out += pautaLine(p, usersById) + '\n'
    })
  }
  return out.trim()
}

/**
 * Genera el texto de agenda de un solo día para copiar a WhatsApp: pautas
 * 'programada' de esa fecha exacta, sin resumen por línea.
 * @param {string} dateKey  'YYYY-MM-DD'
 * @param {Array} pautas
 * @param {Map<string,object>} usersById
 * @returns {string}
 */
export function generateDayAgendaText(dateKey, pautas, usersById) {
  const items = pautas
    .filter((p) => p.pauta_date === dateKey && p.status === 'programada')
    .sort((a, b) => (a.salida || '').localeCompare(b.salida || ''))

  const d = parseISODate(dateKey)
  let out = `${DAYNAMES[d.getDay()]} ${d.getDate()} ${MON3[d.getMonth()]}\n`
  if (!items.length) {
    out += '(Sin pautas agendadas este día)'
    return out
  }
  items.forEach((p) => {
    out += pautaLine(p, usersById) + '\n'
  })
  out += `TOTAL DE PAUTAS: ${items.length}`
  return out.trim()
}

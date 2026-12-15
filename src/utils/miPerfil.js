/**
 * Lógica pura de "Mi perfil" (/mi-perfil). Sin Supabase ni DOM, para testearla sin red.
 * Regla del repo: aritmética de strings 'yyyy-MM-dd', nunca `new Date(string)` (UTC−4 corre el día).
 */
import { PERMISSION_TYPES } from './employeePermissions'
import { resolveVacationStatus, vacationDays } from './employeeCalendar'

/** Roles de una persona sobre una marca, en el orden en que se muestran. */
export const BRAND_ROLES = [
  { key: 'social', label: 'Social manager' },
  { key: 'designer', label: 'Diseño' },
  { key: 'audiovisual', label: 'Audiovisual' },
  { key: 'apoyo', label: 'Apoyo' },
]

function asArray(value) {
  return Array.isArray(value) ? value : []
}

/**
 * Agrupa las marcas ACTIVAS donde `userId` figura, por rol. Una marca puede aparecer en
 * varios roles. `*_id` son texto (users.user_id), y `audiovisual_ids`/`apoyo_ids` son jsonb.
 * Devuelve [{ key, label, clients }] solo con los roles que tienen marcas.
 */
export function clientsByRole(clients = [], userId) {
  if (!userId) return []
  const uid = String(userId)
  const active = clients.filter((c) => !c.deleted_at)
  const matchers = {
    social: (c) => c.social_manager_id != null && String(c.social_manager_id) === uid,
    designer: (c) => c.designer_id != null && String(c.designer_id) === uid,
    audiovisual: (c) => asArray(c.audiovisual_ids).map(String).includes(uid),
    apoyo: (c) => asArray(c.apoyo_ids).map(String).includes(uid),
  }
  return BRAND_ROLES.map(({ key, label }) => ({
    key,
    label,
    clients: active.filter(matchers[key]),
  })).filter((group) => group.clients.length > 0)
}

/** Cantidad de marcas distintas (una marca en dos roles cuenta una vez). */
export function distinctClientCount(groups = []) {
  return new Set(groups.flatMap((g) => g.clients.map((c) => c.id))).size
}

/**
 * Antigüedad legible desde `hireDate` hasta `todayKey` ('yyyy-MM-dd'):
 * "1 año y 4 meses", "5 meses", "Menos de un mes". null si falta la fecha o es futura.
 */
export function tenureLabel(hireDate, todayKey) {
  if (!hireDate || !todayKey) return null
  const [hy, hm, hd] = hireDate.split('-').map(Number)
  const [ty, tm, td] = todayKey.split('-').map(Number)
  let months = (ty - hy) * 12 + (tm - hm)
  if (td < hd) months -= 1
  if (months < 0) return null
  if (months < 1) return 'Menos de un mes'
  const years = Math.floor(months / 12)
  const rest = months % 12
  const y = years === 1 ? '1 año' : `${years} años`
  const m = rest === 1 ? '1 mes' : `${rest} meses`
  if (years === 0) return m
  return rest === 0 ? y : `${y} y ${m}`
}

/**
 * Totales por tipo de los permisos RRHH que tocan el año `year`. `days` solo suma los tipos
 * `fullDay` (llegada tarde / salida temprana son eventos puntuales: cuentan en `count`, no en días).
 * Los días se recortan al año (un registro que cruza fin de año se reparte).
 */
export function permissionTotalsByType(rows = [], year) {
  const yearStart = `${year}-01-01`
  const yearEnd = `${year}-12-31`
  const totals = Object.fromEntries(
    Object.keys(PERMISSION_TYPES).map((key) => [key, { count: 0, days: 0 }]),
  )
  for (const row of rows) {
    if (!totals[row.type]) continue
    if (row.start_date > yearEnd || row.end_date < yearStart) continue
    totals[row.type].count += 1
    if (PERMISSION_TYPES[row.type].fullDay) {
      const start = row.start_date < yearStart ? yearStart : row.start_date
      const end = row.end_date > yearEnd ? yearEnd : row.end_date
      totals[row.type].days += vacationDays(start, end)
    }
  }
  return totals
}

/** Filtra los permisos que tocan el año `year`, más reciente primero. */
export function permissionsInYear(rows = [], year) {
  return rows
    .filter((r) => r.start_date <= `${year}-12-31` && r.end_date >= `${year}-01-01`)
    .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
}

/** Valida el formulario de cambio de clave. Devuelve el mensaje de error o null. */
export function validatePasswordChange({ current, next, confirm }, minLength) {
  if (!current) return 'Escribe tu contraseña actual'
  if (next.length < minLength)
    return `La contraseña nueva debe tener al menos ${minLength} caracteres`
  if (next !== confirm) return 'Las contraseñas no coinciden'
  if (next === current) return 'La contraseña nueva debe ser distinta a la actual'
  return null
}

export const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
]

/** 'yyyy-MM-dd' → '5 ene' (sin pasar por Date: nada de desfase UTC−4). */
export function shortDate(key) {
  if (!key) return ''
  const [, m, d] = key.split('-')
  return `${Number(d)} ${MONTH_NAMES[Number(m) - 1].slice(0, 3).toLowerCase()}`
}

/** Vacaciones con su estado de exhibición resuelto; descarta las rechazadas. */
function resolvedVacations(vacations, todayKey) {
  return vacations
    .map((v) => ({ ...v, display: resolveVacationStatus(v.status, v.end_date, todayKey) }))
    .filter((v) => v.display)
}

/**
 * Próxima vacación o la que está en curso: { vacation, status, daysUntil, days } con
 * `daysUntil` 0 si ya empezó. null si no queda ninguna (ya cumplidas o sin vacaciones).
 */
export function nextVacation(vacations = [], todayKey) {
  const upcoming = resolvedVacations(vacations, todayKey)
    .filter((v) => v.end_date >= todayKey)
    .sort((a, b) => (a.start_date < b.start_date ? -1 : 1))[0]
  if (!upcoming) return null
  return {
    vacation: upcoming,
    status: upcoming.display,
    daysUntil: upcoming.start_date > todayKey ? vacationDays(todayKey, upcoming.start_date) - 1 : 0,
    days: vacationDays(upcoming.start_date, upcoming.end_date),
  }
}

/** Vacaciones que tocan el año `year` (también las que cruzan fin de año), por fecha de inicio. */
export function vacationsInYear(rows = [], year) {
  return rows
    .filter((r) => r.start_date <= `${year}-12-31` && r.end_date >= `${year}-01-01`)
    .sort((a, b) => (a.start_date < b.start_date ? -1 : 1))
}

/**
 * Años que se pueden consultar en Mi perfil, de menor a mayor y sin saltos: desde el más
 * antiguo con datos (o el actual) hasta el más lejano con datos (o el año siguiente al
 * actual, para poder ver vacaciones que ya se asignaron para el año que viene).
 */
export function availableYears(vacations = [], permissions = [], currentYear) {
  const years = [currentYear, currentYear + 1]
  for (const r of [...vacations, ...permissions]) {
    for (const key of [r.start_date, r.end_date]) {
      const y = Number(String(key ?? '').slice(0, 4))
      if (y) years.push(y)
    }
  }
  const min = Math.min(...years.filter((y) => y <= currentYear))
  const max = Math.max(...years.filter((y) => y >= currentYear + 1))
  return Array.from({ length: max - min + 1 }, (_, i) => min + i)
}

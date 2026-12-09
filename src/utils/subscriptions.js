/**
 * Lógica pura de Empresa → Suscripciones: próximo cobro, equivalente mensual y totales.
 * No toca Supabase ni el DOM.
 *
 * Regla dura del repo: aritmética de strings sobre 'yyyy-MM-dd', nunca `new Date(string)`
 * (en UTC−4 corre el día). Los días del mes se calculan con `Date.UTC`, que no depende de
 * la zona horaria.
 */

export const FREQUENCIES = {
  mensual: { label: 'Mensual', months: 1 },
  trimestral: { label: 'Trimestral', months: 3 },
  anual: { label: 'Anual', months: 12 },
}

// Tipo de herramienta (filtro y etiqueta de la lista). Mismas keys que el CHECK
// `company_subscriptions_service_type_check`.
export const SERVICE_TYPES = [
  { key: 'ia', label: 'IA', description: 'Asistentes y modelos: Claude, ChatGPT, Gemini' },
  { key: 'imagen', label: 'Imagen', description: 'Generación, mejora y edición de imágenes' },
  { key: 'video', label: 'Video', description: 'Edición y generación de video: CapCut, TikTok' },
  { key: 'diseno', label: 'Diseño', description: 'Herramientas de diseño gráfico y creativo' },
  { key: 'almacenamiento', label: 'Almacenamiento', description: 'Nube y espacio de archivos' },
  {
    key: 'loyalty',
    label: 'Loyalty',
    description: 'Suscripción de una marca (Cow, Fein, Smashack…). No entra en el reparto por team',
  },
  { key: 'otro', label: 'Otro', description: 'Cualquier otro software' },
]

/** ¿Es una suscripción Loyalty? Van aparte y no entran en el total MDN ni en el reparto. */
export function isLoyalty(sub) {
  return sub?.service_type === 'loyalty'
}

export const CURRENCIES = ['USD', 'Bs', 'EUR']

export const STATUS_META = {
  activa: { label: 'Activa', bg: 'bg-[#e8f5e9]', text: 'text-[#2e7d32]', dot: 'bg-[#2e7d32]' },
  pausada: { label: 'Pausada', bg: 'bg-[#fff3e0]', text: 'text-[#e65100]', dot: 'bg-[#e65100]' },
  cancelada: { label: 'Cancelada', bg: 'bg-[#f5f3eb]', text: 'text-[#888]', dot: 'bg-[#bbb]' },
}

const pad = (n) => String(n).padStart(2, '0')

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function dateKey(year, month, day) {
  return `${year}-${pad(month)}-${pad(Math.min(day, daysInMonth(year, month)))}`
}

function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number)
  return { y, m, d }
}

/**
 * Próximo cobro (yyyy-MM-dd) en o después de `todayKey`, o `null` si la suscripción no
 * está activa o si aún no se conoce el día de cobro (`billing_day` null: fecha por
 * confirmar). Un día que no existe en el mes (31 en febrero) cae en el último día de ese
 * mes. Trimestral/anual cobran en `billing_month` y cada 3/12 meses a partir de él.
 */
export function nextBillingDate(sub, todayKey) {
  if (!sub || sub.status !== 'activa' || sub.billing_day == null) return null
  const step = FREQUENCIES[sub.frequency]?.months ?? 1
  const { y, m } = parseKey(todayKey)
  const anchor = sub.frequency === 'mensual' ? m : (sub.billing_month ?? m)

  // Meses desde el mes ancla hasta el mes de hoy, para alinear a la rejilla del ciclo.
  for (let offset = 0; offset <= 12 + step; offset++) {
    const total = y * 12 + (m - 1) + offset
    const year = Math.floor(total / 12)
    const month = (total % 12) + 1
    const onGrid = (((month - anchor) % step) + step) % step === 0
    if (!onGrid) continue
    const key = dateKey(year, month, sub.billing_day)
    if (key >= todayKey) return key
  }
  return null
}

/** ¿Cobra dentro de los próximos `days` días (incluye hoy)? Pausadas/canceladas o sin día → false. */
export function dueWithin(sub, todayKey, days = 7) {
  const next = nextBillingDate(sub, todayKey)
  return !!next && daysUntil(next, todayKey) <= days
}

/** Datos que faltan por completar de una suscripción no cancelada (para resaltarla). */
export function missingInfo(sub) {
  if (!sub || sub.status === 'cancelada') return []
  const missing = []
  if (!sub.card_last4) missing.push('tarjeta')
  if (sub.billing_day == null) missing.push('fecha de cobro')
  return missing
}

/** Días calendario entre dos yyyy-MM-dd (b - a). */
export function daysUntil(targetKey, todayKey) {
  const a = parseKey(todayKey)
  const b = parseKey(targetKey)
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000)
}

/** Lo que cuesta por mes: anual / 12, trimestral / 3. */
export function monthlyEquivalent(sub) {
  const step = FREQUENCIES[sub.frequency]?.months ?? 1
  return Number(sub.amount || 0) / step
}

/** Total mensual estimado por moneda (solo activas); no convierte entre monedas. */
export function totalsByCurrency(subs = []) {
  const totals = {}
  for (const s of subs) {
    if (s.status !== 'activa') continue
    totals[s.currency] = (totals[s.currency] ?? 0) + monthlyEquivalent(s)
  }
  return totals
}

export function formatAmount(amount, currency) {
  const n = Number(amount || 0).toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return currency === 'USD' ? `$${n}` : currency === 'EUR' ? `€${n}` : `Bs ${n}`
}

// ── Reparto MDN entre teams ─────────────────────────────────────────────────────

const cents = (n) => Math.round(n * 100)

/**
 * Total mensual MDN (USD, solo activas, sin Loyalty) dividido en partes iguales entre
 * `teamCount` teams. El total se redondea a centavos y cada parte también, así que
 * `perTeam × teamCount` puede diferir del total en algún centavo: `roundingDiff` lo informa
 * (positivo = las partes suman de más).
 * @returns {{ mdnTotal: number, loyaltyTotal: number, teamCount: number, perTeam: number,
 *   roundingDiff: number, otherCurrencies: number }}
 */
export function teamSplit(subs = [], teamCount = 0) {
  let mdn = 0
  let loyalty = 0
  let otherCurrencies = 0
  for (const s of subs) {
    if (s.status !== 'activa') continue
    if (s.currency !== 'USD') {
      otherCurrencies += 1
      continue
    }
    if (isLoyalty(s)) loyalty += monthlyEquivalent(s)
    else mdn += monthlyEquivalent(s)
  }
  const totalCents = cents(mdn)
  const perTeamCents = teamCount > 0 ? Math.round(totalCents / teamCount) : 0
  return {
    mdnTotal: totalCents / 100,
    loyaltyTotal: cents(loyalty) / 100,
    teamCount,
    perTeam: perTeamCents / 100,
    roundingDiff: teamCount > 0 ? (perTeamCents * teamCount - totalCents) / 100 : 0,
    otherCurrencies,
  }
}

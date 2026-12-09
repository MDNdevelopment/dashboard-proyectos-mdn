/**
 * Acceso a datos del libro de Finanzas. Normaliza snake_case ↔ camelCase.
 */
import { supabase } from '../../supabase'
import { PLANTILLA, PCTS_DEFAULT } from '../../utils/finanzasLibro'

const PAGINA = 1000

const num = (v) => (v === null || v === undefined ? null : Number(v))

export function normalizarFila(r) {
  return {
    id: r.id,
    tablaId: r.tabla_id,
    orden: Number(r.orden),
    fecha: r.fecha ?? null,
    descripcion: r.descripcion ?? '',
    montoBs: num(r.monto_bs),
    tasa: num(r.tasa),
    montoUsd: num(r.monto_usd),
    formula: r.formula ?? null,
    carteraIds: r.cartera_ids ?? [],
    clientId: r.client_id ?? null,
    nota: r.nota ?? '',
    pagado: r.pagado ?? false,
  }
}

function aColumnas(f, companyId, userId) {
  return {
    id: f.id,
    tabla_id: f.tablaId,
    company_id: companyId,
    orden: f.orden,
    fecha: f.fecha,
    descripcion: f.descripcion,
    monto_bs: f.montoBs,
    tasa: f.tasa,
    monto_usd: f.montoUsd,
    formula: f.formula,
    cartera_ids: f.carteraIds,
    client_id: f.clientId,
    nota: f.nota,
    pagado: f.pagado ?? false,
    updated_by: userId ?? null,
    updated_at: new Date().toISOString(),
  }
}

/** PostgREST corta en 1000 filas: se pagina hasta agotar. */
async function cargarFilas(tablaIds) {
  if (!tablaIds.length) return { data: [], error: null }
  const todas = []
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await supabase
      .from('fin_libro_filas')
      .select('*')
      .in('tabla_id', tablaIds)
      .order('id')
      .range(desde, desde + PAGINA - 1)
    if (error) return { data: null, error }
    todas.push(...data)
    if (data.length < PAGINA) break
  }
  return { data: todas.map(normalizarFila), error: null }
}

export async function loadLibroMes(companyId, year, month) {
  const [tablas, pct] = await Promise.all([
    supabase
      .from('fin_libro_tablas')
      .select('*')
      .eq('company_id', companyId)
      .eq('year', year)
      .eq('month', month)
      .order('orden'),
    supabase
      .from('fin_libro_meses')
      .select('*')
      .eq('company_id', companyId)
      .eq('year', year)
      .eq('month', month)
      .maybeSingle(),
  ])
  if (tablas.error || pct.error) return { error: tablas.error ?? pct.error }
  const filas = await cargarFilas(tablas.data.map((t) => t.id))
  if (filas.error) return { error: filas.error }
  const p = pct.data
  return {
    error: null,
    tablas: tablas.data,
    filas: filas.data,
    pcts: p
      ? {
          gastos: Number(p.pct_gastos),
          socios: Number(p.pct_socios),
          ganancia: Number(p.pct_ganancia),
        }
      : PCTS_DEFAULT,
    cerrado: Boolean(p?.closed),
    cerradoEn: p?.closed_at ?? null,
  }
}

/** Tablas y filas de los últimos `n` meses hasta (year, month), para la tendencia. */
export async function loadTendencia(companyId, year, month, n = 6) {
  const fin = year * 12 + month
  const { data, error } = await supabase
    .from('fin_libro_tablas')
    .select('*')
    .eq('company_id', companyId)
    .gte('year', Math.floor((fin - n) / 12))
    .lte('year', year)
  if (error) return { tablas: [], filas: [], error }
  const tablas = data.filter((t) => {
    const x = t.year * 12 + t.month
    return x > fin - n && x <= fin
  })
  const filas = await cargarFilas(tablas.map((t) => t.id))
  return { tablas, filas: filas.data ?? [], error: filas.error }
}

export async function guardarFilas(filas, { companyId, userId }) {
  if (!filas.length) return { error: null }
  return supabase.from('fin_libro_filas').upsert(filas.map((f) => aColumnas(f, companyId, userId)))
}

export async function borrarFila(id) {
  return supabase.from('fin_libro_filas').delete().eq('id', id)
}

export async function crearTabla({ companyId, year, month, vista, titulo, orden }) {
  return supabase
    .from('fin_libro_tablas')
    .insert({ company_id: companyId, year, month, vista, rol: 'libre', titulo, orden })
}

export async function renombrarTabla(id, titulo) {
  return supabase.from('fin_libro_tablas').update({ titulo }).eq('id', id)
}

export async function borrarTabla(id) {
  return supabase.from('fin_libro_tablas').delete().eq('id', id)
}

const mesAnterior = (year, month) =>
  month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }

export async function loadMesAnterior(companyId, year, month) {
  const a = mesAnterior(year, month)
  return loadLibroMes(companyId, a.year, a.month)
}

/**
 * Abre un mes con las tablas de la hoja. Hereda del mes anterior los títulos y las
 * tablas libres (sin filas) y los % de reparto.
 */
export async function abrirMes({ companyId, year, month }) {
  const prev = await loadMesAnterior(companyId, year, month)
  if (prev.error) return { error: prev.error }
  const titulos = new Map(prev.tablas.map((t) => [t.rol, t.titulo]))
  const tablas = [
    ...PLANTILLA.map((t) => ({ ...t, titulo: titulos.get(t.rol) ?? t.titulo })),
    ...prev.tablas
      .filter((t) => t.rol === 'libre')
      .map((t) => ({ vista: t.vista, rol: t.rol, titulo: t.titulo })),
  ].map((t, i) => ({ ...t, orden: i, company_id: companyId, year, month }))

  const { error } = await supabase.from('fin_libro_tablas').insert(tablas)
  if (error) return { error }
  return guardarPcts({ companyId, year, month, pcts: prev.pcts })
}

export async function guardarPcts({ companyId, year, month, pcts }) {
  return supabase.from('fin_libro_meses').upsert({
    company_id: companyId,
    year,
    month,
    pct_gastos: pcts.gastos,
    pct_socios: pcts.socios,
    pct_ganancia: pcts.ganancia,
  })
}

/**
 * Cierra o reabre el mes. Solo manda `closed`: si la fila del mes ya existe, sus %
 * no se tocan; los triggers ponen `closed_at`/`closed_by` y bloquean el mes cerrado.
 */
export async function cambiarCierre({ companyId, year, month, cerrado }) {
  return supabase
    .from('fin_libro_meses')
    .upsert({ company_id: companyId, year, month, closed: cerrado })
}

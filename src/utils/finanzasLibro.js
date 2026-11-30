/**
 * Lógica pura del libro de Finanzas (réplica de la hoja de Administración):
 * lectura de números y fórmulas, pegado desde hoja de cálculo, derivados de cada
 * fila, fusión con cambios remotos y totales del dashboard.
 */

export const VISTAS = [
  { key: 'relacion', label: 'Relación' },
  { key: 'distribucion', label: 'Distribución' },
  { key: 'cuentas', label: 'Ganancia socio' },
]

// El orden de $, Bs y saldo es el de la hoja, para que pegar un bloque caiga en su sitio.
const LIBRE = ['fecha', 'descripcion', 'usd', 'bs', 'tasa', 'nota']
const CUENTA = ['fecha', 'descripcion', 'bs', 'usd', 'saldo', 'tasa', 'nota']
// Ganancia y Socios se llevan como una cuenta: es la pestaña "Ganancia socio".
const PARTIDA = CUENTA

/** Columnas de cada tipo de tabla. */
export const COLUMNAS_POR_ROL = {
  cartera: ['descripcion', 'usd', 'pct', 'nota'],
  cobro_bs: ['descripcion', 'bs', 'cubre', 'pct', 'nota'],
  cobro_divisa: ['descripcion', 'usd', 'cubre', 'pct', 'nota'],
  campana: ['descripcion', 'bs', 'usd', 'nota'],
  ingreso_extra: ['fecha', 'descripcion', 'usd', 'nota'],
  ganancia: PARTIDA,
  socios: PARTIDA,
  gasto: ['fecha', 'descripcion', 'usd', 'bs', 'tasa', 'nota'],
  cuenta_ganancia: CUENTA,
  cuenta_socios: CUENTA,
  libre: LIBRE,
}

export const columnasDe = (rol) => COLUMNAS_POR_ROL[rol] ?? LIBRE

/** Tablas que trae un mes nuevo (las mismas de la hoja). */
export const PLANTILLA = [
  { vista: 'relacion', rol: 'cartera', titulo: 'Cartera de clientes' },
  { vista: 'relacion', rol: 'cobro_bs', titulo: 'Cobrado en bolívares' },
  { vista: 'relacion', rol: 'cobro_divisa', titulo: 'Cobrado en divisa' },
  { vista: 'relacion', rol: 'campana', titulo: 'Campañas' },
  { vista: 'relacion', rol: 'ingreso_extra', titulo: 'Ingresos extra' },
  { vista: 'distribucion', rol: 'ganancia', titulo: 'Ganancia (10%)' },
  { vista: 'distribucion', rol: 'socios', titulo: 'Socios (18%)' },
  { vista: 'distribucion', rol: 'gasto', titulo: 'Gastos generales (72%)' },
  { vista: 'cuentas', rol: 'cuenta_ganancia', titulo: 'Saldo de ganancia' },
  { vista: 'cuentas', rol: 'cuenta_socios', titulo: 'Saldo de socios' },
]

export const PCTS_DEFAULT = { gastos: 72, socios: 18, ganancia: 10 }

// ── Números, fórmulas y fechas ────────────────────────────────────────────────

const redondear = (n, d = 4) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d

/**
 * Lee un número escrito como en Venezuela ("1.470.000,50") o con punto decimal
 * ("894.88"). Devuelve `null` si está vacío o no es un número.
 */
export function parseNumero(texto) {
  if (typeof texto === 'number') return Number.isFinite(texto) ? texto : null
  let s = String(texto ?? '')
    .replace(/bs\.?|\$|\s/gi, '')
    .trim()
  if (!s) return null
  const negativo = s.startsWith('-')
  if (negativo || s.startsWith('+')) s = s.slice(1)
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null

  const puntos = (s.match(/\./g) ?? []).length
  const comas = (s.match(/,/g) ?? []).length
  let decimal = null
  if (puntos && comas) decimal = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.'
  else if (comas === 1) decimal = ','
  else if (puntos === 1 && !/^[1-9]\d{0,2}\.\d{3}$/.test(s)) decimal = '.'

  let limpio = ''
  if (decimal) {
    const corte = s.lastIndexOf(decimal)
    limpio = `${s.slice(0, corte).replace(/[.,]/g, '')}.${s.slice(corte + 1)}`
  } else {
    limpio = s.replace(/[.,]/g, '')
  }
  const n = Number(limpio)
  if (!Number.isFinite(n)) return null
  return negativo ? -n : n
}

/** Árbol de una expresión aritmética (+ − × ÷ y paréntesis). Sin `eval`. */
function arbol(expresion) {
  const tokens = expresion
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .match(/[\d.,]+|[-+*/()]|\S/g)
  if (!tokens) return null
  let i = 0

  function suma() {
    let nodo = producto()
    while (nodo && (tokens[i] === '+' || tokens[i] === '-')) {
      const op = tokens[i++]
      const der = producto()
      nodo = der && { op, izq: nodo, der }
    }
    return nodo
  }
  function producto() {
    let nodo = factor()
    while (nodo && (tokens[i] === '*' || tokens[i] === '/')) {
      const op = tokens[i++]
      const der = factor()
      nodo = der && { op, izq: nodo, der }
    }
    return nodo
  }
  function factor() {
    const t = tokens[i++]
    if (t === undefined) return null
    if (t === '-') {
      const n = factor()
      return n && { op: '-', izq: { valor: 0 }, der: n }
    }
    if (t === '+') return factor()
    if (t === '(') {
      const n = suma()
      if (tokens[i++] !== ')') return null
      return n
    }
    const valor = parseNumero(t)
    return valor === null ? null : { valor }
  }

  const raiz = suma()
  return i === tokens.length ? raiz : null
}

function valorDe(nodo) {
  if (!nodo) return null
  if (!nodo.op) return nodo.valor
  const a = valorDe(nodo.izq)
  const b = valorDe(nodo.der)
  if (a === null || b === null) return null
  const r = nodo.op === '+' ? a + b : nodo.op === '-' ? a - b : nodo.op === '*' ? a * b : a / b
  return Number.isFinite(r) ? r : null
}

/** Valor de lo escrito en una celda numérica: número suelto o fórmula con "=". */
export function parseCelda(texto) {
  const s = String(texto ?? '').trim()
  if (!s.startsWith('=')) return { valor: parseNumero(s), formula: null, raiz: null }
  const raiz = arbol(s.slice(1))
  const valor = valorDe(raiz)
  return { valor, formula: valor === null ? null : s, raiz }
}

/** "2/11", "02/11/2026" o "2026-11-02" → ISO. `anio` completa las que no lo traen. */
export function parseFecha(texto, anio) {
  const s = String(texto ?? '').trim()
  if (!s) return null
  let y, m, d
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (r) [, y, m, d] = r.map(Number)
  else {
    r = s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?$/)
    if (!r) return null
    d = Number(r[1])
    m = Number(r[2])
    y = r[3] ? Number(r[3].length === 2 ? `20${r[3]}` : r[3]) : anio
  }
  const f = new Date(y, m - 1, d)
  if (f.getFullYear() !== y || f.getMonth() !== m - 1 || f.getDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Bloque copiado de Excel/Sheets (TSV) → matriz de celdas. */
export function parsePegado(texto) {
  const lineas = String(texto ?? '')
    .replace(/\r/g, '')
    .split('\n')
  while (lineas.length && lineas[lineas.length - 1] === '') lineas.pop()
  return lineas.map((l) => l.split('\t'))
}

// ── Filas ─────────────────────────────────────────────────────────────────────

export function nuevaFila(tablaId, orden) {
  return {
    id: crypto.randomUUID(),
    tablaId,
    orden,
    fecha: null,
    descripcion: '',
    montoBs: null,
    tasa: null,
    montoUsd: null,
    formula: null,
    carteraIds: [],
    clientId: null,
    nota: '',
  }
}

export function filaVacia(f) {
  return (
    !f.fecha &&
    !f.descripcion &&
    f.montoBs === null &&
    f.tasa === null &&
    f.montoUsd === null &&
    !f.carteraIds.length &&
    !f.nota
  )
}

const derivado = (f) => f.montoBs !== null && f.tasa !== null && f.tasa !== 0

/**
 * Aplica lo escrito en una celda. Con Bs y tasa el $ se calcula solo; escribir
 * el $ a mano manda sobre ambos. En la celda $, "=Bs/tasa" se reparte en las dos.
 */
export function aplicarCelda(fila, columna, texto, anio) {
  if (columna === 'descripcion') return { ...fila, descripcion: texto }
  if (columna === 'nota') return { ...fila, nota: texto }
  if (columna === 'fecha') return { ...fila, fecha: parseFecha(texto, anio) }

  const { valor, formula, raiz } = parseCelda(texto)
  // Texto a medio escribir ("=1500/") o inválido: no toca la fila.
  if (valor === null && String(texto).trim() !== '') return fila

  if (columna === 'usd') {
    if (formula && raiz?.op === '/' && !raiz.der.op) {
      return {
        ...fila,
        montoBs: redondear(valorDe(raiz.izq)),
        tasa: raiz.der.valor,
        montoUsd: redondear(valor),
        formula,
      }
    }
    return {
      ...fila,
      montoUsd: valor === null ? null : redondear(valor),
      montoBs: derivado(fila) ? null : fila.montoBs,
      tasa: derivado(fila) ? null : fila.tasa,
      formula,
    }
  }

  const campo = columna === 'bs' ? 'montoBs' : 'tasa'
  const nueva = { ...fila, [campo]: valor === null ? null : redondear(valor), formula }
  if (derivado(nueva)) nueva.montoUsd = redondear(nueva.montoBs / nueva.tasa)
  else if (derivado(fila)) nueva.montoUsd = null
  return nueva
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** Filas nuevas o modificadas respecto a lo último guardado. */
export function filasCambiadas(actuales, guardadas) {
  const previas = new Map((guardadas ?? []).map((f) => [f.id, f]))
  return actuales.filter((f) => {
    const p = previas.get(f.id)
    return p ? !igual(f, p) : !filaVacia(f)
  })
}

/**
 * Fusión a tres bandas al recargar: gana el servidor, salvo en las filas con
 * cambios locales sin guardar. Las que otro borró desaparecen.
 */
export function fusionarFilas(locales, base, servidor) {
  const porIdLocal = new Map(locales.map((f) => [f.id, f]))
  const porIdBase = new Map(base.map((f) => [f.id, f]))
  const enServidor = new Set(servidor.map((f) => f.id))
  const resultado = servidor.map((s) => {
    const l = porIdLocal.get(s.id)
    const b = porIdBase.get(s.id)
    return l && b && !igual(l, b) ? l : s
  })
  for (const l of locales) {
    if (enServidor.has(l.id)) continue
    // Se conservan las nuevas y las que nunca se enviaron: una fila en blanco no se
    // guarda, aunque quede en la base y luego se escriba en ella.
    const b = porIdBase.get(l.id)
    if (!b || filaVacia(b) || filaVacia(l)) resultado.push(l)
  }
  return resultado
}

export function filasDeTabla(filas, tablaId) {
  return filas.filter((f) => f.tablaId === tablaId).sort((a, b) => a.orden - b.orden)
}

// ── Totales ───────────────────────────────────────────────────────────────────

export const sumar = (filas, campo = 'montoUsd') =>
  redondear(filas.reduce((t, f) => t + (f[campo] ?? 0), 0))

/** Saldo acumulado ($) fila por fila. */
export function saldos(filas) {
  let saldo = 0
  return filas.map((f) => (saldo = redondear(saldo + (f.montoUsd ?? 0))))
}

export function filasDeRol(tablas, filas, rol) {
  const ids = new Set(tablas.filter((t) => t.rol === rol).map((t) => t.id))
  return filas.filter((f) => ids.has(f.tablaId) && !filaVacia(f))
}

/** Parte de la cartera (0–1) que representan las marcas marcadas en un cobro. */
export function pctDeCartera(carteraIds, cartera) {
  const total = sumar(cartera)
  if (!total) return 0
  const ids = new Set(carteraIds)
  return sumar(cartera.filter((c) => ids.has(c.id))) / total
}

/** Marcas de la cartera que ningún cobro del mes cubre. */
export function pendientesPorCobrar(tablas, filas) {
  const cubiertas = new Set(
    [
      ...filasDeRol(tablas, filas, 'cobro_bs'),
      ...filasDeRol(tablas, filas, 'cobro_divisa'),
    ].flatMap((f) => f.carteraIds),
  )
  return filasDeRol(tablas, filas, 'cartera')
    .filter((c) => !cubiertas.has(c.id))
    .sort((a, b) => a.orden - b.orden)
}

export function resumenMes(tablas, filas, pcts = PCTS_DEFAULT) {
  const de = (rol) => filasDeRol(tablas, filas, rol)
  const cartera = sumar(de('cartera'))
  const pendiente = sumar(pendientesPorCobrar(tablas, filas))
  const gastos = sumar(de('gasto'))
  const presupuestoGastos = redondear((cartera * pcts.gastos) / 100)
  return {
    cartera,
    cobradoDivisa: sumar(de('cobro_divisa')),
    cobradoBs: sumar(de('cobro_bs'), 'montoBs'),
    pendiente,
    pctCobranza: cartera ? (cartera - pendiente) / cartera : 0,
    gastos,
    presupuestoGastos,
    disponibleGastos: redondear(presupuestoGastos - gastos),
    ganancia: sumar(de('ganancia')),
    socios: sumar(de('socios')),
    cuentaGanancia: sumar(de('cuenta_ganancia')),
    cuentaSocios: sumar(de('cuenta_socios')),
    ingresosExtra: sumar(de('ingreso_extra')),
  }
}

/** Gastos agrupados por descripción, de mayor a menor. */
export function topGastos(tablas, filas, limite = 8) {
  const grupos = new Map()
  for (const f of filasDeRol(tablas, filas, 'gasto')) {
    const nombre = f.descripcion.trim().toUpperCase() || 'SIN DESCRIPCIÓN'
    grupos.set(nombre, redondear((grupos.get(nombre) ?? 0) + (f.montoUsd ?? 0)))
  }
  return [...grupos]
    .map(([nombre, total]) => ({ nombre, total }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limite)
}

/** Serie mensual para el dashboard: solo meses que ya tienen libro. */
export function tendencia(tablas, filas) {
  const meses = new Map()
  for (const t of tablas) {
    const clave = `${t.year}-${String(t.month).padStart(2, '0')}`
    meses.set(clave, [...(meses.get(clave) ?? []), t])
  }
  return [...meses]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([mes, ts]) => {
      const r = resumenMes(ts, filas)
      return {
        mes,
        cartera: r.cartera,
        cobrado: redondear(r.cartera - r.pendiente, 2),
        gastos: r.gastos,
      }
    })
}

export function formatoUsd(n) {
  const opciones = { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }
  return `$${(n ?? 0).toLocaleString('es-VE', opciones)}`
}

/** Valor de celda: miles con punto, decimales con coma, sin ceros de relleno. */
export function formatoCelda(n, decimales = 2) {
  return n === null || n === undefined
    ? ''
    : n.toLocaleString('es-VE', { maximumFractionDigits: decimales, useGrouping: 'always' })
}

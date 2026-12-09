import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ respuestas: [], llamadas: [] }))

vi.mock('../supabase', () => {
  const from = (tabla) => {
    const llamada = { tabla, pasos: [] }
    db.llamadas.push(llamada)
    const q = new Proxy(
      {},
      {
        get(_, metodo) {
          if (metodo === 'then') {
            const r = db.respuestas.shift() ?? { data: [], error: null }
            return (ok, ko) => Promise.resolve(r).then(ok, ko)
          }
          return (...args) => {
            llamada.pasos.push([metodo, ...args])
            return q
          }
        },
      },
    )
    return q
  }
  return { supabase: { from } }
})

import * as api from '../components/finanzas/libroApi'
import { PLANTILLA } from '../utils/finanzasLibro'

const paso = (llamada, metodo) => llamada.pasos.find((p) => p[0] === metodo)
const ok = (data) => ({ data, error: null })

beforeEach(() => {
  db.respuestas = []
  db.llamadas = []
})

describe('libroApi', () => {
  it('pagina las filas hasta agotarlas y normaliza los números', async () => {
    const cruda = (i) => ({ id: `f${i}`, tabla_id: 't1', orden: '1', monto_usd: '2.5' })
    db.respuestas = [
      ok([{ id: 't1', rol: 'gasto' }]),
      ok(null),
      ok(Array.from({ length: 1000 }, (_, i) => cruda(i))),
      ok([cruda(1000)]),
    ]
    const r = await api.loadLibroMes('co', 2026, 11)
    expect(r.filas).toHaveLength(1001)
    expect(r.filas[0]).toMatchObject({
      tablaId: 't1',
      montoUsd: 2.5,
      montoBs: null,
      pagado: false,
    })
    expect(paso(db.llamadas[3], 'range')).toEqual(['range', 1000, 1999])
    expect(r.pcts).toEqual({ gastos: 72, socios: 18, ganancia: 10 })
  })

  it('guarda con las columnas de la base y no llama si no hay filas', async () => {
    await api.guardarFilas([], { companyId: 'co' })
    expect(db.llamadas).toHaveLength(0)
    await api.guardarFilas([{ id: 'a', tablaId: 't', montoUsd: 3, carteraIds: [], pagado: true }], {
      companyId: 'co',
      userId: 'u',
    })
    expect(paso(db.llamadas[0], 'upsert')[1][0]).toMatchObject({
      id: 'a',
      tabla_id: 't',
      company_id: 'co',
      monto_usd: 3,
      pagado: true,
      updated_by: 'u',
    })
  })

  it('abrir un mes hereda títulos, tablas libres y % del anterior (enero mira diciembre)', async () => {
    db.respuestas = [
      ok([
        { id: 't1', rol: 'gasto', titulo: 'Mis gastos', vista: 'distribucion' },
        { id: 't2', rol: 'libre', titulo: 'Compra de $', vista: 'relacion' },
      ]),
      ok({ pct_gastos: '70', pct_socios: '20', pct_ganancia: '10' }),
    ]
    await api.abrirMes({ companyId: 'co', year: 2027, month: 1 })
    expect(db.llamadas[0].pasos).toContainEqual(['eq', 'year', 2026])
    expect(db.llamadas[0].pasos).toContainEqual(['eq', 'month', 12])
    const insert = db.llamadas.find((l) => paso(l, 'insert'))
    const tablas = paso(insert, 'insert')[1]
    expect(tablas).toHaveLength(PLANTILLA.length + 1)
    expect(tablas.find((t) => t.rol === 'gasto').titulo).toBe('Mis gastos')
    expect(tablas.at(-1)).toMatchObject({ rol: 'libre', titulo: 'Compra de $', year: 2027 })
    const pcts = db.llamadas.find((l) => l.tabla === 'fin_libro_meses' && paso(l, 'upsert'))
    expect(paso(pcts, 'upsert')[1]).toMatchObject({ pct_gastos: 70, pct_socios: 20 })
  })

  it('la tendencia toma solo los 6 meses que terminan en el pedido, cruzando de año', async () => {
    const t = (id, year, month) => ({ id, year, month })
    db.respuestas = [
      ok([t('viejo', 2026, 8), t('a', 2026, 9), t('b', 2027, 2), t('futuro', 2027, 3)]),
    ]
    const r = await api.loadTendencia('co', 2027, 2)
    expect(r.tablas.map((x) => x.id)).toEqual(['a', 'b'])
  })

  it('lee si el mes está cerrado', async () => {
    db.respuestas = [
      ok([]),
      ok({ pct_gastos: '72', pct_socios: '18', pct_ganancia: '10', closed: true }),
    ]
    const r = await api.loadLibroMes('co', 2026, 11)
    expect(r.cerrado).toBe(true)
  })

  it('cerrar o reabrir solo manda closed, sin tocar los %', async () => {
    await api.cambiarCierre({ companyId: 'co', year: 2026, month: 11, cerrado: true })
    const fila = paso(db.llamadas[0], 'upsert')[1]
    expect(db.llamadas[0].tabla).toBe('fin_libro_meses')
    expect(fila).toEqual({ company_id: 'co', year: 2026, month: 11, closed: true })
  })
})

import { describe, it, expect } from 'vitest'
import {
  aplicarCelda,
  columnasDe,
  filaVacia,
  filasCambiadas,
  fusionarFilas,
  nuevaFila,
  parseCelda,
  parseFecha,
  parseNumero,
  parsePegado,
  pendientesPorCobrar,
  resumenMes,
  saldos,
  tendencia,
  topGastos,
} from '../utils/finanzasLibro'

const fila = (tablaId, extra = {}) => ({ ...nuevaFila(tablaId, 1), ...extra })

describe('parseNumero', () => {
  it.each([
    ['1.470.000,50', 1470000.5],
    ['1.470.000', 1470000],
    ['1.500', 1500],
    ['894.88', 894.88],
    ['889,57', 889.57],
    ['12345.67', 12345.67],
    ['1,470,000.50', 1470000.5],
    ['$ 2.600', 2600],
    ['-3700', -3700],
    ['0,125', 0.125],
  ])('lee %s', (texto, esperado) => {
    expect(parseNumero(texto)).toBe(esperado)
  })

  it('devuelve null con vacío o texto', () => {
    expect(parseNumero('')).toBeNull()
    expect(parseNumero('abc')).toBeNull()
  })
})

describe('parseCelda', () => {
  it('evalúa fórmulas con paréntesis', () => {
    expect(parseCelda('=(3350+1998)/891,11').valor).toBeCloseTo(6.0015, 4)
    expect(parseCelda('=2+3*4').valor).toBe(14)
    expect(parseCelda('=-10+4').valor).toBe(-6)
  })

  it('rechaza lo incompleto, la división por cero y el código', () => {
    expect(parseCelda('=1500/').valor).toBeNull()
    expect(parseCelda('=1/0').valor).toBeNull()
    expect(parseCelda('=alert(1)').valor).toBeNull()
  })
})

describe('parseFecha y parsePegado', () => {
  it('completa el año y valida el día', () => {
    expect(parseFecha('2/11', 2026)).toBe('2026-11-02')
    expect(parseFecha('02/11/25', 2026)).toBe('2025-11-02')
    expect(parseFecha('31/02', 2026)).toBeNull()
  })

  it('parte un bloque copiado de la hoja', () => {
    expect(parsePegado('AGUAS\t1500\r\nTDC\t200\n')).toEqual([
      ['AGUAS', '1500'],
      ['TDC', '200'],
    ])
  })
})

describe('aplicarCelda', () => {
  it('reparte =Bs/tasa de la celda $ en Bs, tasa y $', () => {
    const f = aplicarCelda(fila('t'), 'usd', '=1500/889,57', 2026)
    expect(f).toMatchObject({ montoBs: 1500, tasa: 889.57, formula: '=1500/889,57' })
    expect(f.montoUsd).toBeCloseTo(1.6862, 4)
  })

  it('calcula el $ con Bs y tasa, y lo limpia si se borra la tasa', () => {
    let f = aplicarCelda(fila('t'), 'bs', '147.000', 2026)
    f = aplicarCelda(f, 'tasa', '990', 2026)
    expect(f.montoUsd).toBeCloseTo(148.4848, 4)
    expect(aplicarCelda(f, 'tasa', '', 2026).montoUsd).toBeNull()
  })

  it('un $ escrito a mano manda sobre Bs y tasa', () => {
    const conTasa = fila('t', { montoBs: 100, tasa: 10, montoUsd: 10 })
    expect(aplicarCelda(conTasa, 'usd', '85', 2026)).toMatchObject({
      montoUsd: 85,
      montoBs: null,
      tasa: null,
    })
  })

  it('ignora una fórmula a medio escribir', () => {
    const f = fila('t', { montoUsd: 5 })
    expect(aplicarCelda(f, 'usd', '=1500/', 2026)).toBe(f)
  })
})

describe('guardado y fusión', () => {
  it('solo manda filas nuevas con contenido o modificadas', () => {
    const a = fila('t', { descripcion: 'A' })
    const vacia = fila('t')
    expect(filasCambiadas([a, vacia], [])).toEqual([a])
    expect(filasCambiadas([a], [a])).toEqual([])
    const editada = { ...a, nota: 'x' }
    expect(filasCambiadas([editada], [a])).toEqual([editada])
  })

  it('conserva lo local sin guardar, trae lo ajeno y quita lo borrado', () => {
    const a = fila('t', { id: 'a', descripcion: 'A' })
    const b = fila('t', { id: 'b', descripcion: 'B' })
    const c = fila('t', { id: 'c', descripcion: 'C' })
    const nueva = fila('t', { id: 'n', descripcion: 'sin guardar' })
    const miA = { ...a, descripcion: 'A mía' }
    const suB = { ...b, descripcion: 'B suya' }
    const r = fusionarFilas([miA, b, c, nueva], [a, b, c], [a, suB])
    expect(r).toEqual([miA, suB, nueva])
  })
})

describe('totales', () => {
  const tablas = ['cartera', 'cobro_divisa', 'cobro_bs', 'gasto', 'ganancia'].map((rol) => ({
    id: rol,
    rol,
    year: 2026,
    month: 11,
  }))
  const filas = [
    fila('cartera', { id: 'c1', descripcion: 'MARCA A', montoUsd: 850 }),
    fila('cartera', { id: 'c2', descripcion: 'MARCA B', montoUsd: 1500 }),
    fila('cartera', { id: 'c3', descripcion: 'MARCA C', montoUsd: 650 }),
    fila('cobro_divisa', { descripcion: 'MARCA A', montoUsd: 850, carteraIds: ['c1'] }),
    fila('cobro_bs', { descripcion: 'MARCA C', montoBs: 730000, carteraIds: ['c3'] }),
    fila('gasto', { descripcion: 'gasolina van', montoUsd: 29 }),
    fila('gasto', { descripcion: 'GASOLINA VAN', montoUsd: 30 }),
    fila('gasto', { descripcion: 'AGUAS', montoUsd: 2 }),
  ]

  it('deriva el pendiente de las marcas que ningún cobro cubre', () => {
    expect(pendientesPorCobrar(tablas, filas).map((f) => f.id)).toEqual(['c2'])
  })

  it('el presupuesto de gastos sale de la cartera, no de lo cobrado', () => {
    const r = resumenMes(tablas, filas)
    expect(r).toMatchObject({
      cartera: 3000,
      pendiente: 1500,
      pctCobranza: 0.5,
      cobradoDivisa: 850,
      cobradoBs: 730000,
      presupuestoGastos: 2160,
      gastos: 61,
      disponibleGastos: 2099,
    })
  })

  it('saldo acumulado, top de gastos y serie mensual', () => {
    expect(saldos([{ montoUsd: 10 }, { montoUsd: null }, { montoUsd: -3 }])).toEqual([10, 10, 7])
    expect(topGastos(tablas, filas)[0]).toEqual({ nombre: 'GASOLINA VAN', total: 59 })
    expect(tendencia(tablas, filas)).toEqual([
      { mes: '2026-11', cartera: 3000, cobrado: 1500, gastos: 61 },
    ])
  })
})

describe('fusión de una fila que se guardó en blanco', () => {
  it('no se pierde si se escribe en ella antes de la recarga', () => {
    const enBlanco = fila('t', { id: 'x' })
    const escrita = { ...enBlanco, descripcion: 'AGUAS' }
    expect(fusionarFilas([escrita], [enBlanco], [])).toEqual([escrita])
  })
})

describe('pagado en Clientes', () => {
  it('la tabla de clientes lleva el check y una fila marcada no está vacía', () => {
    expect(columnasDe('cartera')[0]).toBe('pagado')
    expect(nuevaFila('t', 1).pagado).toBe(false)
    expect(filaVacia(nuevaFila('t', 1))).toBe(true)
    expect(filaVacia({ ...nuevaFila('t', 1), pagado: true })).toBe(false)
  })
})

import { describe, it, expect } from 'vitest'
import {
  computeReunionesMeta,
  countMarcasSinReunion,
  staleMeetingClients,
} from '../utils/reunionesMeta'

const CLIENTS = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }]

describe('computeReunionesMeta', () => {
  it('sin justificativos, la meta es 1 por cada marca', () => {
    expect(computeReunionesMeta(CLIENTS, {})).toBe(3)
  })

  it('descuenta las marcas justificadas como "no_aplica"', () => {
    expect(computeReunionesMeta(CLIENTS, { c1: 'no_aplica' })).toBe(2)
  })

  it('NO descuenta otros justificativos (reprogramado_cliente, no_cumplio)', () => {
    expect(computeReunionesMeta(CLIENTS, { c1: 'reprogramado_cliente', c2: 'no_cumplio' })).toBe(3)
  })

  it('todas en "no_aplica" da meta 0', () => {
    expect(
      computeReunionesMeta(CLIENTS, { c1: 'no_aplica', c2: 'no_aplica', c3: 'no_aplica' }),
    ).toBe(0)
  })

  it('ignora justificativos de ids que no están en el roster', () => {
    expect(computeReunionesMeta(CLIENTS, { fantasma: 'no_aplica' })).toBe(3)
  })

  it('roster vacío da meta 0', () => {
    expect(computeReunionesMeta([], { c1: 'no_aplica' })).toBe(0)
  })

  it('defaults: sin argumentos da meta 0', () => {
    expect(computeReunionesMeta()).toBe(0)
  })
})

describe('countMarcasSinReunion', () => {
  it('sin justificativos, cuenta las marcas sin reunión', () => {
    expect(countMarcasSinReunion(CLIENTS, ['c1'], {})).toBe(2)
  })

  it('una marca sin reunión pero justificada "no_aplica" no cuenta', () => {
    expect(countMarcasSinReunion(CLIENTS, ['c1'], { c2: 'no_aplica' })).toBe(1)
  })

  it('todas con reunión o "no_aplica" da 0', () => {
    expect(countMarcasSinReunion(CLIENTS, ['c1'], { c2: 'no_aplica', c3: 'no_aplica' })).toBe(0)
  })

  it('otros justificativos (reprogramado_cliente, no_cumplio) sí cuentan como pendientes', () => {
    expect(
      countMarcasSinReunion(CLIENTS, ['c1'], { c2: 'reprogramado_cliente', c3: 'no_cumplio' }),
    ).toBe(2)
  })

  it('defaults: sin argumentos da 0', () => {
    expect(countMarcasSinReunion()).toBe(0)
  })
})

describe('staleMeetingClients', () => {
  const NOW = new Date('2026-12-08T12:00:00Z')
  const daysAgo = (n) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString()
  const daysAhead = (n) => new Date(NOW.getTime() + n * 24 * 60 * 60 * 1000).toISOString()
  const clients = [
    { id: 'a', name: 'Alfa' },
    { id: 'b', name: 'Beta' },
    { id: 'c', name: 'Gamma' },
    { id: 'd', name: 'Delta' },
  ]

  it('incluye las que pasaron el umbral y las que nunca se reunieron; excluye las recientes', () => {
    const meetings = [
      { client_ids: ['a'], status: 'realizada', starts_at: daysAgo(25) },
      { client_ids: ['b'], status: 'realizada', starts_at: daysAgo(5) },
      { client_ids: ['c'], status: 'realizada', starts_at: daysAgo(20) },
    ]
    const rows = staleMeetingClients(clients, meetings, NOW)
    expect(rows.map((r) => r.client.id)).toEqual(['d', 'a'])
    expect(rows[0].days).toBeNull()
    expect(rows[1].days).toBe(25)
  })

  it('solo cuenta reuniones realizadas: una programada pasada o cancelada no reinicia', () => {
    const meetings = [
      { client_ids: ['a'], status: 'realizada', starts_at: daysAgo(40) },
      { client_ids: ['a'], status: 'programada', starts_at: daysAgo(3) },
      { client_ids: ['a'], status: 'cancelada', starts_at: daysAgo(2) },
    ]
    const rows = staleMeetingClients([clients[0]], meetings, NOW)
    expect(rows).toHaveLength(1)
    expect(rows[0].days).toBe(40)
  })

  it('toma la reunión realizada más reciente y cuenta todas las marcas de la reunión', () => {
    const meetings = [
      { client_ids: ['a', 'b'], status: 'realizada', starts_at: daysAgo(30) },
      { client_ids: ['a'], status: 'realizada', starts_at: daysAgo(2) },
    ]
    const ids = staleMeetingClients(clients.slice(0, 2), meetings, NOW).map((r) => r.client.id)
    expect(ids).toEqual(['b'])
  })

  it('tolera reuniones viejas con solo client_id escalar', () => {
    const meetings = [{ client_id: 'a', status: 'realizada', starts_at: daysAgo(3) }]
    expect(staleMeetingClients([clients[0]], meetings, NOW)).toEqual([])
  })

  it('marca hasUpcoming si hay una programada a futuro, sin sacarla de la lista', () => {
    const meetings = [{ client_ids: ['a'], status: 'programada', starts_at: daysAhead(2) }]
    const [row] = staleMeetingClients([clients[0]], meetings, NOW)
    expect(row.hasUpcoming).toBe(true)
    expect(row.days).toBeNull()
  })

  it('ordena: nunca primero, luego más días, y empates por nombre', () => {
    const meetings = [
      { client_ids: ['a'], status: 'realizada', starts_at: daysAgo(30) },
      { client_ids: ['b'], status: 'realizada', starts_at: daysAgo(50) },
      { client_ids: ['c'], status: 'realizada', starts_at: daysAgo(30) },
    ]
    const ids = staleMeetingClients(clients, meetings, NOW).map((r) => r.client.name)
    expect(ids).toEqual(['Delta', 'Beta', 'Alfa', 'Gamma'])
  })
})

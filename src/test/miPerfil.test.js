import { describe, expect, it } from 'vitest'
import {
  clientsByRole,
  distinctClientCount,
  permissionTotalsByType,
  permissionsInYear,
  tenureLabel,
  validatePasswordChange,
} from '../utils/miPerfil'

describe('clientsByRole', () => {
  const clients = [
    {
      id: 1,
      name: 'A',
      social_manager_id: 'u1',
      designer_id: 'u2',
      audiovisual_ids: ['u3'],
      apoyo_ids: [],
    },
    {
      id: 2,
      name: 'B',
      social_manager_id: 'u2',
      designer_id: 'u1',
      audiovisual_ids: ['u1', 'u3'],
      apoyo_ids: ['u1'],
    },
    { id: 3, name: 'C', social_manager_id: 'u1', deleted_at: '2026-01-01', audiovisual_ids: null },
  ]

  it('agrupa por rol, ignora archivadas y omite roles vacíos', () => {
    const groups = clientsByRole(clients, 'u1')
    expect(groups.map((g) => [g.key, g.clients.map((c) => c.name)])).toEqual([
      ['social', ['A']],
      ['designer', ['B']],
      ['audiovisual', ['B']],
      ['apoyo', ['B']],
    ])
  })

  it('cuenta una marca en varios roles una sola vez', () => {
    expect(distinctClientCount(clientsByRole(clients, 'u1'))).toBe(2)
  })

  it('devuelve [] sin userId o sin marcas', () => {
    expect(clientsByRole(clients, null)).toEqual([])
    expect(clientsByRole(clients, 'nadie')).toEqual([])
  })
})

describe('tenureLabel', () => {
  it('formatea años y meses', () => {
    expect(tenureLabel('2025-08-10', '2026-12-14')).toBe('1 año y 4 meses')
    expect(tenureLabel('2026-07-20', '2026-12-14')).toBe('4 meses')
    expect(tenureLabel('2024-12-14', '2026-12-14')).toBe('2 años')
  })
  it('no cuenta el mes incompleto', () => {
    expect(tenureLabel('2026-11-20', '2026-12-14')).toBe('Menos de un mes')
  })
  it('null si falta la fecha o es futura', () => {
    expect(tenureLabel(null, '2026-12-14')).toBeNull()
    expect(tenureLabel('2027-01-01', '2026-12-14')).toBeNull()
  })
})

describe('permissionTotalsByType', () => {
  const rows = [
    { id: 1, type: 'permiso', start_date: '2026-03-02', end_date: '2026-03-03' },
    { id: 2, type: 'reposo', start_date: '2025-12-30', end_date: '2026-01-02' },
    { id: 3, type: 'llegada_tarde', start_date: '2026-05-05', end_date: '2026-05-05' },
    { id: 4, type: 'permiso', start_date: '2025-01-01', end_date: '2025-01-02' },
  ]
  it('suma días solo de tipos de día completo y recorta al año', () => {
    const t = permissionTotalsByType(rows, 2026)
    expect(t.permiso).toEqual({ count: 1, days: 2 })
    expect(t.reposo).toEqual({ count: 1, days: 2 })
    expect(t.llegada_tarde).toEqual({ count: 1, days: 0 })
  })
  it('permissionsInYear filtra y ordena reciente primero', () => {
    expect(permissionsInYear(rows, 2026).map((r) => r.id)).toEqual([3, 1, 2])
  })
})

describe('validatePasswordChange', () => {
  it('valida cada regla en orden', () => {
    expect(
      validatePasswordChange({ current: '', next: 'abcdefgh', confirm: 'abcdefgh' }, 8),
    ).toMatch(/actual/)
    expect(validatePasswordChange({ current: 'x', next: 'corta', confirm: 'corta' }, 8)).toMatch(
      /al menos 8/,
    )
    expect(validatePasswordChange({ current: 'x', next: 'abcdefgh', confirm: 'otra' }, 8)).toMatch(
      /no coinciden/,
    )
    expect(
      validatePasswordChange({ current: 'abcdefgh', next: 'abcdefgh', confirm: 'abcdefgh' }, 8),
    ).toMatch(/distinta/)
    expect(
      validatePasswordChange({ current: 'x', next: 'abcdefgh', confirm: 'abcdefgh' }, 8),
    ).toBeNull()
  })
})

import { availableYears, nextVacation, shortDate, vacationsInYear } from '../utils/miPerfil'

describe('próxima vacación y fechas cortas', () => {
  const vacations = [
    { id: 1, start_date: '2026-08-10', end_date: '2026-08-21', status: 'confirmed' },
    { id: 2, start_date: '2026-12-21', end_date: '2026-12-31', status: 'confirmed' },
    { id: 3, start_date: '2026-02-02', end_date: '2026-02-06', status: 'rejected' },
  ]

  it('nextVacation devuelve la próxima y los días que faltan', () => {
    const n = nextVacation(vacations, '2026-12-14')
    expect(n.vacation.id).toBe(2)
    expect(n.daysUntil).toBe(7)
    expect(n.days).toBe(11)
    expect(n.status).toBe('confirmed')
  })

  it('nextVacation marca daysUntil 0 si está en curso y null si no queda ninguna', () => {
    expect(nextVacation(vacations, '2026-12-25').daysUntil).toBe(0)
    expect(nextVacation(vacations, '2027-01-02')).toBeNull()
    expect(nextVacation([], '2026-12-14')).toBeNull()
  })

  it('shortDate formatea sin Date', () => {
    expect(shortDate('2026-12-21')).toBe('21 dic')
    expect(shortDate('2026-01-05')).toBe('5 ene')
  })
})

describe('vacationsInYear y availableYears', () => {
  const vacs = [
    { id: 1, start_date: '2025-12-29', end_date: '2026-01-04', status: 'confirmed' },
    { id: 2, start_date: '2026-08-10', end_date: '2026-08-21', status: 'confirmed' },
    { id: 3, start_date: '2027-01-02', end_date: '2027-01-16', status: 'confirmed' },
  ]

  it('vacationsInYear incluye las que cruzan fin de año y ordena por inicio', () => {
    expect(vacationsInYear(vacs, 2026).map((v) => v.id)).toEqual([1, 2])
    expect(vacationsInYear(vacs, 2027).map((v) => v.id)).toEqual([3])
    expect(vacationsInYear(vacs, 2024)).toEqual([])
  })

  it('availableYears siempre incluye el año actual y el siguiente', () => {
    expect(availableYears([], [], 2026)).toEqual([2026, 2027])
  })

  it('availableYears se extiende al pasado con permisos antiguos, sin saltos', () => {
    const perms = [{ id: 9, type: 'permiso', start_date: '2024-05-02', end_date: '2024-05-03' }]
    expect(availableYears(vacs, perms, 2026)).toEqual([2024, 2025, 2026, 2027])
  })

  it('availableYears llega más lejos que el año siguiente si ya hay datos', () => {
    const lejos = [{ id: 7, start_date: '2029-01-02', end_date: '2029-01-09', status: 'confirmed' }]
    expect(availableYears(lejos, [], 2026)).toEqual([2026, 2027, 2028, 2029])
  })
})

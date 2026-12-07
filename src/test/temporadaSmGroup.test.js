import { SM_SORT_CYCLE, groupClientsBySm, indexAssignments, personName } from '../utils/temporada'

const LINE = { id: 'l1', lead_user_id: 'u-jefe' }
const USERS = new Map([
  ['u-ana', { user_id: 'u-ana', first_name: 'Ana', last_name: 'Zea' }],
  ['u-maria', { user_id: 'u-maria', first_name: 'María', last_name: 'Pérez' }],
  ['u-bianca', { user_id: 'u-bianca', first_name: 'Bianca', last_name: 'Ruiz' }],
])
const CLIENTS = [
  { id: 'c1', name: 'Comesaña', social_manager_id: 'u-maria' },
  { id: 'c2', name: 'AMS', social_manager_id: 'u-bianca' },
  { id: 'c3', name: 'Alpitech', social_manager_id: 'u-maria' },
  { id: 'c4', name: 'Sin nadie', social_manager_id: null },
  { id: 'c5', name: 'CEI', social_manager_id: 'u-ana' },
]

const group = (clients, assignments = [], direction = 'asc') =>
  groupClientsBySm(clients, {
    assignmentIndex: indexAssignments(assignments),
    lineOf: () => LINE,
    usersById: USERS,
    direction,
  })
const summary = (groups) => groups.map((g) => [g.label, g.clients.map((c) => c.name)])

describe('groupClientsBySm', () => {
  it('junta las cuentas de cada SM, ordena los grupos por nombre y las cuentas por nombre', () => {
    expect(summary(group(CLIENTS))).toEqual([
      ['Ana Zea', ['CEI']],
      ['Bianca Ruiz', ['AMS']],
      ['María Pérez', ['Alpitech', 'Comesaña']],
      ['Sin SM', ['Sin nadie']],
    ])
  })

  it('en Z→A invierte los grupos pero «Sin SM» sigue al final', () => {
    expect(group(CLIENTS, [], 'desc').map((g) => g.label)).toEqual([
      'María Pérez',
      'Bianca Ruiz',
      'Ana Zea',
      'Sin SM',
    ])
  })

  it('usa el SM cambiado a mano en la temporada, no el de MAPPI', () => {
    const groups = group(CLIENTS, [{ id: 'a1', client_id: 'c2', role: 'sm', user_id: 'u-maria' }])
    expect(summary(groups).find(([label]) => label === 'María Pérez')[1]).toEqual([
      'Alpitech',
      'AMS',
      'Comesaña',
    ])
    expect(groups.some((g) => g.label === 'Bianca Ruiz')).toBe(false)
  })

  it('una asignación manual a «Ninguno» deja la cuenta en «Sin SM»', () => {
    const groups = group(CLIENTS, [{ id: 'a1', client_id: 'c5', role: 'sm', user_id: null }])
    expect(groups.at(-1)).toMatchObject({ label: 'Sin SM' })
    expect(groups.at(-1).clients.map((c) => c.name)).toEqual(['CEI', 'Sin nadie'])
  })

  it('no modifica el arreglo de cuentas recibido', () => {
    const input = [...CLIENTS]
    group(input)
    expect(input).toEqual(CLIENTS)
  })

  it('el ciclo del orden es apagado → A→Z → Z→A → apagado', () => {
    expect(SM_SORT_CYCLE.off).toBe('asc')
    expect(SM_SORT_CYCLE.asc).toBe('desc')
    expect(SM_SORT_CYCLE.desc).toBe('off')
  })

  it('personName arma el nombre completo', () => {
    expect(personName({ first_name: 'María', last_name: 'Pérez' })).toBe('María Pérez')
    expect(personName({ first_name: 'Ana' })).toBe('Ana')
    expect(personName(undefined)).toBe('')
  })
})

/**
 * Tests para BaseView — filtro de Apoyo de dirección (multi-select por persona).
 */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { format } from 'date-fns'
import { vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { createSupabaseMock, makeQuery } from './helpers/supabaseMock'

vi.mock('../supabase', () => ({
  supabase: createSupabaseMock({
    tables: {
      tasks: () => makeQuery(null),
    },
  }),
}))

vi.mock('../components/tareas/taskStatus', () => ({
  updateTaskStatus: vi.fn(),
}))

import BaseView from '../components/tareas/BaseView'

// ── Datos de prueba ────────────────────────────────────────────────────────────

const TEAM = {
  id: 't1',
  name: 'Redes',
  member_user_ids: ['u-ana', 'u-bruno'],
}

const USERS_MAP = new Map([
  [
    'u-ana',
    { user_id: 'u-ana', first_name: 'Ana', last_name: 'Gómez', access_level: 1, avatar_url: null },
  ],
  [
    'u-bruno',
    {
      user_id: 'u-bruno',
      first_name: 'Bruno',
      last_name: 'López',
      access_level: 1,
      avatar_url: null,
    },
  ],
  [
    'u-dir1',
    {
      user_id: 'u-dir1',
      first_name: 'Diana',
      last_name: 'Ruiz',
      access_level: 4,
      avatar_url: null,
    },
  ],
  [
    'u-dir2',
    {
      user_id: 'u-dir2',
      first_name: 'Pedro',
      last_name: 'Castro',
      access_level: 3,
      avatar_url: null,
    },
  ],
])

function makeTask(overrides) {
  return {
    id: Math.random().toString(36).slice(2),
    team_id: 't1',
    description: 'Tarea base',
    client: 'Cliente',
    status: 'En proceso',
    support_id: null,
    assignee_ids: [],
    request_date: '2026-01-10',
    due_date: null,
    closed_date: null,
    client_id: null,
    ...overrides,
  }
}

const TASKS = [
  makeTask({ id: 'task-1', description: 'Sin apoyo', support_id: null }),
  makeTask({ id: 'task-2', description: 'Apoyo Diana', client: 'Marca A', support_id: 'u-dir1' }),
  makeTask({ id: 'task-3', description: 'Apoyo Pedro', client: 'Marca B', support_id: 'u-dir2' }),
]

function renderBase(tasks = TASKS) {
  return render(
    <MemoryRouter>
      <BaseView
        tasks={tasks}
        teams={[TEAM]}
        team={TEAM}
        usersMap={USERS_MAP}
        clientsById={new Map()}
        onOpenTask={() => {}}
        onUpdated={() => {}}
      />
    </MemoryRouter>,
  )
}

// Abre el dropdown y devuelve el panel con testid
async function openDropdown(user) {
  await user.click(screen.getByRole('button', { name: /apoyo dir./i }))
  return screen.getByTestId('direction-filter-panel')
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe('BaseView — filtro de apoyo de dirección', () => {
  it('el botón de filtro muestra "Apoyo dir.: todos" por defecto', () => {
    renderBase()
    expect(screen.getByRole('button', { name: /apoyo dir.: todos/i })).toBeInTheDocument()
  })

  it('abre el dropdown con usuarios de access_level >= 3', async () => {
    const user = userEvent.setup()
    renderBase()
    const panel = await openDropdown(user)
    expect(within(panel).getByText('Diana Ruiz')).toBeInTheDocument()
    expect(within(panel).getByText('Pedro Castro')).toBeInTheDocument()
  })

  it('el dropdown no muestra usuarios con access_level < 3', async () => {
    const user = userEvent.setup()
    renderBase()
    const panel = await openDropdown(user)
    expect(within(panel).queryByText('Ana Gómez')).not.toBeInTheDocument()
    expect(within(panel).queryByText('Bruno López')).not.toBeInTheDocument()
  })

  it('seleccionar un usuario filtra las tareas por su support_id', async () => {
    const user = userEvent.setup()
    renderBase()
    const panel = await openDropdown(user)
    await user.click(within(panel).getByText('Diana Ruiz'))
    // Click fuera para cerrar el dropdown
    await user.click(document.body)
    expect(screen.getByText('Apoyo Diana')).toBeInTheDocument()
    expect(screen.queryByText('Apoyo Pedro')).not.toBeInTheDocument()
    expect(screen.queryByText('Sin apoyo')).not.toBeInTheDocument()
  })

  it('seleccionar dos usuarios muestra tareas de ambos (OR)', async () => {
    const user = userEvent.setup()
    renderBase()
    const panel = await openDropdown(user)
    await user.click(within(panel).getByText('Diana Ruiz'))
    await user.click(within(panel).getByText('Pedro Castro'))
    await user.click(document.body)
    expect(screen.getByText('Apoyo Diana')).toBeInTheDocument()
    expect(screen.getByText('Apoyo Pedro')).toBeInTheDocument()
    expect(screen.queryByText('Sin apoyo')).not.toBeInTheDocument()
  })

  it('sin selección muestra todas las tareas del team', () => {
    renderBase()
    expect(screen.getByText('Sin apoyo')).toBeInTheDocument()
    expect(screen.getByText('Apoyo Diana')).toBeInTheDocument()
    expect(screen.getByText('Apoyo Pedro')).toBeInTheDocument()
  })

  it('"Limpiar filtros" vacía la selección de dirección', async () => {
    const user = userEvent.setup()
    renderBase()
    const panel = await openDropdown(user)
    await user.click(within(panel).getByText('Diana Ruiz'))
    await user.click(document.body)
    await user.click(screen.getByRole('button', { name: /limpiar filtros/i }))
    expect(screen.getByText('Sin apoyo')).toBeInTheDocument()
    expect(screen.getByText('Apoyo Diana')).toBeInTheDocument()
  })

  it('initialFilter={ support: "all" } (card "Apoyo dir." del dashboard) marca a todos los directores', () => {
    render(
      <MemoryRouter>
        <BaseView
          tasks={TASKS}
          teams={[TEAM]}
          team={TEAM}
          usersMap={USERS_MAP}
          clientsById={new Map()}
          onOpenTask={() => {}}
          onUpdated={() => {}}
          initialFilter={{ support: 'all' }}
        />
      </MemoryRouter>,
    )
    // Ambos directores quedan preseleccionados: solo se ven las tareas con apoyo
    expect(screen.getByRole('button', { name: /apoyo: diana \+1/i })).toBeInTheDocument()
    expect(screen.getByText('Apoyo Diana')).toBeInTheDocument()
    expect(screen.getByText('Apoyo Pedro')).toBeInTheDocument()
    expect(screen.queryByText('Sin apoyo')).not.toBeInTheDocument()
  })
})

describe('BaseView — orden de columnas al hacer click en el header', () => {
  const SORT_TASKS = [
    makeTask({ id: 's1', description: 'Tarea Z', client: 'Zeta', request_date: '2026-01-01' }),
    makeTask({ id: 's2', description: 'Tarea A', client: 'Alfa', request_date: '2026-01-03' }),
    makeTask({ id: 's3', description: 'Tarea M', client: 'Medio', request_date: '2026-01-02' }),
  ]

  it('por defecto ordena por Solicitud, más reciente primero', () => {
    renderBase(SORT_TASKS)
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('Alfa')).toBeInTheDocument()
  })

  it('click en "Cliente" ordena alfabéticamente ascendente; un segundo click invierte el orden', async () => {
    const user = userEvent.setup()
    renderBase(SORT_TASKS)

    await user.click(screen.getByText('Cliente'))
    let rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('Alfa')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Zeta')).toBeInTheDocument()

    await user.click(screen.getByText('Cliente'))
    rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('Zeta')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Alfa')).toBeInTheDocument()
  })

  it('click en "Solicitud" ordena por fecha ascendente', async () => {
    const user = userEvent.setup()
    renderBase(SORT_TASKS)
    await user.click(screen.getByText('Solicitud'))
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('Zeta')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Alfa')).toBeInTheDocument()
  })
})

describe('BaseView — filtro por mes (monthIdx)', () => {
  // Enero 2026 = 2026*12 + 0 ; Marzo 2026 = 2026*12 + 2
  const JAN_2026 = 2026 * 12 + 0
  const MAR_2026 = 2026 * 12 + 2

  const MONTH_TASKS = [
    makeTask({
      id: 'jan-open',
      description: 'Iniciada en enero, abierta',
      request_date: '2026-01-05',
      status: 'En proceso',
    }),
    makeTask({
      id: 'jan-closed',
      description: 'Cerrada en enero',
      request_date: '2026-01-05',
      due_date: '2026-01-20',
      closed_date: '2026-01-20',
      status: 'Terminado',
    }),
    makeTask({
      id: 'mar-new',
      description: 'Nace en marzo',
      request_date: '2026-03-02',
      status: 'Pendiente',
    }),
  ]

  function renderBaseWithMonth(monthIdx) {
    return render(
      <MemoryRouter>
        <BaseView
          tasks={MONTH_TASKS}
          teams={[TEAM]}
          team={TEAM}
          usersMap={USERS_MAP}
          clientsById={new Map()}
          monthIdx={monthIdx}
          onOpenTask={() => {}}
          onUpdated={() => {}}
        />
      </MemoryRouter>,
    )
  }

  it('en enero muestra las tareas activas ese mes y oculta las que aún no nacen', () => {
    renderBaseWithMonth(JAN_2026)
    expect(screen.getByText('Iniciada en enero, abierta')).toBeInTheDocument()
    expect(screen.getByText('Cerrada en enero')).toBeInTheDocument()
    expect(screen.queryByText('Nace en marzo')).not.toBeInTheDocument()
  })

  it('en marzo sigue mostrando la tarea arrastrada abierta y oculta la ya cerrada en enero', () => {
    renderBaseWithMonth(MAR_2026)
    expect(screen.getByText('Iniciada en enero, abierta')).toBeInTheDocument()
    expect(screen.getByText('Nace en marzo')).toBeInTheDocument()
    expect(screen.queryByText('Cerrada en enero')).not.toBeInTheDocument()
  })
})

describe('BaseView — checkbox "Ocultar completadas"', () => {
  // done-1 se cierra en el mes actual real (BaseView filtra también por monthIdx, que por
  // defecto es el mes de hoy) para que este suite sea independiente de ese otro filtro.
  // Fecha LOCAL: con toISOString() (UTC) caía en el mes siguiente el último día del mes
  // a partir de las 20:00 en Venezuela y la tarea quedaba fuera del mes mostrado.
  const TODAY_MONTH_TASK_DATE = format(new Date(), 'yyyy-MM-dd')
  const COMPLETED_TASKS = [
    makeTask({ id: 'open-1', description: 'Tarea abierta', status: 'En proceso' }),
    makeTask({
      id: 'done-1',
      description: 'Tarea terminada',
      status: 'Terminado',
      request_date: TODAY_MONTH_TASK_DATE,
      closed_date: TODAY_MONTH_TASK_DATE,
    }),
  ]

  function renderBaseAt(initialEntry) {
    return render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <BaseView
          tasks={COMPLETED_TASKS}
          teams={[TEAM]}
          team={TEAM}
          usersMap={USERS_MAP}
          clientsById={new Map()}
          onOpenTask={() => {}}
          onUpdated={() => {}}
        />
      </MemoryRouter>,
    )
  }

  it('por defecto (sin ?hideDone=1) el checkbox está desmarcado y se ven las completadas', () => {
    renderBaseAt('/tareas?view=base')
    const checkbox = screen.getByRole('checkbox', { name: /ocultar completadas/i })
    expect(checkbox).not.toBeChecked()
    expect(screen.getByText('Tarea terminada')).toBeInTheDocument()
  })

  it('marcar el checkbox oculta las tareas Terminado y conserva el resto', async () => {
    const user = userEvent.setup()
    renderBaseAt('/tareas?view=base')
    await user.click(screen.getByRole('checkbox', { name: /ocultar completadas/i }))
    expect(screen.queryByText('Tarea terminada')).not.toBeInTheDocument()
    expect(screen.getByText('Tarea abierta')).toBeInTheDocument()
  })

  it('con ?hideDone=1 en la URL el checkbox arranca marcado y las completadas no aparecen', () => {
    renderBaseAt('/tareas?view=base&hideDone=1')
    const checkbox = screen.getByRole('checkbox', { name: /ocultar completadas/i })
    expect(checkbox).toBeChecked()
    expect(screen.queryByText('Tarea terminada')).not.toBeInTheDocument()
    expect(screen.getByText('Tarea abierta')).toBeInTheDocument()
  })

  it('"Limpiar filtros" desmarca el checkbox y vuelve a mostrar las completadas', async () => {
    const user = userEvent.setup()
    renderBaseAt('/tareas?view=base&hideDone=1')
    expect(screen.queryByText('Tarea terminada')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /limpiar filtros/i }))
    expect(screen.getByRole('checkbox', { name: /ocultar completadas/i })).not.toBeChecked()
    expect(screen.getByText('Tarea terminada')).toBeInTheDocument()
  })
})

describe('BaseView — logos de todos los clientes de una tarea multi-cliente', () => {
  const CLIENTS_BY_ID = new Map([
    ['c1', { id: 'c1', name: 'Marca A', logo_url: 'https://logos.test/a.png' }],
    ['c2', { id: 'c2', name: 'Marca B', logo_url: null }],
  ])

  function renderWithClients(tasks) {
    return render(
      <MemoryRouter>
        <BaseView
          tasks={tasks}
          teams={[TEAM]}
          team={TEAM}
          usersMap={USERS_MAP}
          clientsById={CLIENTS_BY_ID}
          onOpenTask={() => {}}
          onUpdated={() => {}}
        />
      </MemoryRouter>,
    )
  }

  it('tarea con un solo cliente: un logo y el nombre, sin regresión', () => {
    renderWithClients([makeTask({ id: 'task-1', client_id: 'c1', client_ids: ['c1'] })])
    expect(screen.getAllByRole('img', { name: 'Marca A' })).toHaveLength(1)
    expect(
      within(screen.getByRole('row', { name: /Marca A/ })).getByText('Marca A'),
    ).toBeInTheDocument()
  })

  it('tarea con varios client_ids: se ven los logos de todos, apilados', () => {
    renderWithClients([makeTask({ id: 'task-1', client_id: 'c1', client_ids: ['c1', 'c2'] })])
    const row = screen.getByRole('row', { name: /Marca A/ })
    expect(within(row).getByRole('img', { name: 'Marca A' })).toBeInTheDocument()
    // Marca B no tiene logo_url: se pinta como inicial, no como <img>.
    expect(within(row).getByText('M', { selector: 'span' })).toBeInTheDocument()
    expect(within(row).getByText('Marca A +1')).toBeInTheDocument()
  })

  it('usa client_ids[0] para el primer logo aunque difiera del legacy client_id', () => {
    // client_id (legado) apunta a c2, pero la posición 0 real de client_ids es c1: el
    // logo mostrado debe ser el de c1, no el de client_id.
    renderWithClients([makeTask({ id: 'task-1', client_id: 'c2', client_ids: ['c1', 'c2'] })])
    const row = screen.getByRole('row', { name: /Marca A/ })
    expect(within(row).getByText('Marca A +1')).toBeInTheDocument()
    expect(within(row).getByRole('img', { name: 'Marca A' })).toBeInTheDocument()
  })

  it('cliente sin logo_url se pinta como inicial', () => {
    renderWithClients([makeTask({ id: 'task-1', client_id: 'c2', client_ids: ['c2'] })])
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    const row = screen.getByRole('row', { name: /Marca B/ })
    expect(within(row).getByText('M', { selector: 'span' })).toBeInTheDocument()
  })
})

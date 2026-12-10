/**
 * Tests de FinanzasView — reconciliación del reporte contra el roster de clientes.
 * Cubre que un mes ya PASADO (o cerrado) se muestre congelado tal cual se guardó,
 * sin re-sincronizar contra la cartera actual: un cliente archivado después de ese
 * mes debe seguir apareciendo, y uno agregado después no debe aparecer retroactivamente.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'

const mockLoadReport = vi.fn()
const mockLoadPrevReport = vi.fn()
const mockLoadClients = vi.fn()
const mockLoadCompanyEmployees = vi.fn()
const mockUpsertReport = vi.fn()
const mockUpdateEmployeeSalaries = vi.fn()
const mockLoadRecentReports = vi.fn()

vi.mock('../components/metricas/metricsApi', () => ({
  loadReport: (...a) => mockLoadReport(...a),
  loadPrevReport: (...a) => mockLoadPrevReport(...a),
  loadClients: (...a) => mockLoadClients(...a),
  loadCompanyEmployees: (...a) => mockLoadCompanyEmployees(...a),
  upsertReport: (...a) => mockUpsertReport(...a),
  saveReportKeys: (...a) => mockUpsertReport(...a),
  OPERATIONAL_KEYS: [
    'reuniones',
    'productividad',
    'crecimiento',
    'solicitudes',
    'pautas',
    'piezas',
    'feedback',
  ],
  updateEmployeeSalaries: (...a) => mockUpdateEmployeeSalaries(...a),
  loadRecentReports: (...a) => mockLoadRecentReports(...a),
}))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ can: () => true, userProfile: { admin: true } }),
}))

import FinanzasView from '../components/metricas/FinanzasView'

function makeReportData(ingresos) {
  return {
    reuniones: { realizadas: 0, meta: 15, comentario: null },
    productividad: { tareas: [] },
    crecimiento: { items: [] },
    solicitudes: { solicitudes: 0, editadas: 0 },
    pautas: { items: [] },
    piezas: { piezas: 0, editadas: 0 },
    feedback: { items: [] },
    finanzas: { ingresos, gastosOperativos: [], sueldos: [], otrosGastos: [] },
  }
}

const LINE = { id: 'line-1', name: 'Georgina', member_user_ids: [] }

function renderView(props = {}) {
  return render(
    <MemoryRouter>
      <FinanzasView line={LINE} companyId="co-1" year={2026} month={7} {...props} />
    </MemoryRouter>,
  )
}

describe('FinanzasView — meses pasados congelados no reconcilian contra el roster actual', () => {
  // Fija "hoy" en 2026-07-17 para que julio 2026 sea el mes en curso y junio 2026
  // sea un mes pasado, sin depender de la fecha real del sistema al correr el test.
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-07-17T12:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const CLIENTES_ROSTER = [
    { id: 'c-1', name: 'Banco Exterior', logo_url: null, deleted_at: null, monthly_fee: 100 },
    // Se dio de baja el 20 de junio: en junio estuvo activa, en julio ya no.
    {
      id: 'c-2',
      name: 'Marca Archivada',
      logo_url: null,
      deleted_at: '2026-06-20T00:00:00Z',
      monthly_fee: 50,
    },
    // Se agregó recién ahora: no existía cuando se guardó el reporte de junio.
    { id: 'c-3', name: 'Marca Nueva', logo_url: null, deleted_at: null, monthly_fee: 75 },
  ]

  function reportSavedInJune() {
    // Snapshot tal como habría quedado guardado en junio: solo c-1 y c-2 (c-3 no existía).
    return makeReportData([
      { id: 'ing-c-1', clienteId: 'c-1', descripcion: 'Banco Exterior', monto: 100 },
      { id: 'ing-c-2', clienteId: 'c-2', descripcion: 'Marca Archivada', monto: 50 },
    ])
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockLoadPrevReport.mockResolvedValue({ data: null, error: null })
    mockLoadClients.mockResolvedValue({ data: CLIENTES_ROSTER, error: null })
    mockLoadCompanyEmployees.mockResolvedValue({ data: [], error: null })
    mockUpsertReport.mockResolvedValue({ data: null, error: null })
    mockUpdateEmployeeSalaries.mockResolvedValue({ error: null })
    mockLoadRecentReports.mockResolvedValue({ data: [], error: null })
    mockLoadReport.mockResolvedValue({ data: { data: reportSavedInJune() }, error: null })
  })

  it('junio (mes pasado): conserva el ingreso de la marca archivada y NO agrega el de la marca nueva', async () => {
    renderView({ month: 6 })
    await waitFor(() => {
      expect(screen.getByText(/Ingresos brutos/)).toBeInTheDocument()
    })
    expect(await screen.findByText('Marca Archivada')).toBeInTheDocument()
    expect(screen.queryByText('Marca Nueva')).not.toBeInTheDocument()
  })

  it('julio (mes en curso): descarta el ingreso de la marca archivada en junio y agrega el de la marca nueva', async () => {
    renderView({ month: 7 })
    await waitFor(() => {
      expect(screen.getByText(/Ingresos brutos/)).toBeInTheDocument()
    })
    expect(await screen.findByText('Marca Nueva')).toBeInTheDocument()
    expect(screen.queryByText('Marca Archivada')).not.toBeInTheDocument()
  })

  it('reporte cerrado en el mes en curso también queda congelado (conserva la marca archivada)', async () => {
    renderView({ month: 7, closed: true })
    await waitFor(() => {
      expect(screen.getByText(/Ingresos brutos/)).toBeInTheDocument()
    })
    expect(await screen.findByText('Marca Archivada')).toBeInTheDocument()
    expect(screen.queryByText('Marca Nueva')).not.toBeInTheDocument()
  })
})

describe('FinanzasView — nómina heredada por carry-forward en un mes ya pasado', () => {
  // Regresión del bug real: el reporte de agosto de Team Bianca se creó en septiembre, ya
  // congelado, así que heredó la nómina de julio sin que syncReportClients la depurara.
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-07-17T12:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  // Baja el 20 de mayo: en junio ya no debería cobrar.
  const SALIENTE = {
    user_id: 'u-saliente',
    first_name: 'Andres',
    last_name: 'Barboza',
    deleted_at: '2026-05-20T00:00:00Z',
    baja_incluye_mes: false,
    monthly_salary: 300,
  }
  const ACTIVA = {
    user_id: 'u-activa',
    first_name: 'Bianca',
    last_name: 'Rodríguez',
    deleted_at: null,
    monthly_salary: 750,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockLoadClients.mockResolvedValue({ data: [], error: null })
    mockLoadCompanyEmployees.mockResolvedValue({ data: [SALIENTE, ACTIVA], error: null })
    mockUpsertReport.mockResolvedValue({ data: null, error: null })
    mockUpdateEmployeeSalaries.mockResolvedValue({ error: null })
    mockLoadRecentReports.mockResolvedValue({ data: [], error: null })
    // Junio no tiene reporte guardado: se inicializa por carry-forward desde mayo.
    mockLoadReport.mockResolvedValue({ data: null, error: null })
    const mayo = makeReportData([])
    mayo.finanzas.sueldos = [
      { id: 'sue-u-saliente', empleadoId: 'u-saliente', descripcion: 'Andres Barboza', monto: 300 },
      { id: 'sue-u-activa', empleadoId: 'u-activa', descripcion: 'Bianca Rodríguez', monto: 750 },
    ]
    mockLoadPrevReport.mockResolvedValue({ data: { data: mayo }, error: null })
  })

  it('no arrastra al empleado dado de baja antes de ese mes', async () => {
    renderView({ month: 6, line: { ...LINE, member_user_ids: ['u-activa'] } })
    expect(await screen.findByText('Bianca Rodríguez')).toBeInTheDocument()
    expect(screen.queryByText('Andres Barboza')).not.toBeInTheDocument()
  })
})

describe('FinanzasView — eliminar una fila de sueldo ligada a empleado', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-07-17T12:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockLoadPrevReport.mockResolvedValue({ data: null, error: null })
    mockLoadClients.mockResolvedValue({ data: [], error: null })
    mockLoadCompanyEmployees.mockResolvedValue({ data: [], error: null })
    mockUpsertReport.mockResolvedValue({ data: null, error: null })
    mockUpdateEmployeeSalaries.mockResolvedValue({ error: null })
    mockLoadRecentReports.mockResolvedValue({ data: [], error: null })
    const junio = makeReportData([])
    junio.finanzas.sueldos = [
      { id: 'sue-u-x', empleadoId: 'u-x', descripcion: 'Paula Viloria', monto: 225 },
    ]
    mockLoadReport.mockResolvedValue({ data: { data: junio }, error: null })
  })

  async function borrarPaula(user) {
    expect(await screen.findByText('Paula Viloria')).toBeInTheDocument()
    const fila = screen.getByText('Paula Viloria').closest('div')
    await user.click(within(fila.parentElement).getByTitle('Eliminar'))
  }

  it('la fila de empleado tiene botón de eliminar y al usarlo desaparece', async () => {
    const user = userEvent.setup()
    // Junio es mes pasado: congelado, la fila se muestra tal cual se guardó.
    renderView({ month: 6 })

    await borrarPaula(user)

    await waitFor(() => {
      expect(screen.queryByText('Paula Viloria')).not.toBeInTheDocument()
    })
  })

  it('tras eliminar se guarda solo, sin botón ni aviso de «falta guardar»', async () => {
    const user = userEvent.setup()
    renderView({ month: 6 })

    await borrarPaula(user)

    expect(screen.queryByRole('button', { name: /Guardar finanzas/i })).not.toBeInTheDocument()
    await waitFor(() => expect(mockUpsertReport).toHaveBeenCalled(), { timeout: 4000 })
    const saved = mockUpsertReport.mock.calls[0][4]
    expect(Object.keys(saved)).toEqual(['finanzas'])
    expect(JSON.stringify(saved.finanzas.sueldos)).not.toMatch(/Paula/)
    await waitFor(() => expect(screen.getByTestId('autosave-status')).toHaveTextContent(/Guardado/))
  })
})

describe('FinanzasView — ingresos «Solo este mes» y modo solo lectura', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-07-17T12:00:00'))
    vi.clearAllMocks()
    mockLoadPrevReport.mockResolvedValue({ data: null, error: null })
    mockLoadClients.mockResolvedValue({
      data: [{ id: 'c-1', name: 'Banco Exterior', monthly_fee: 100 }],
      error: null,
    })
    mockLoadCompanyEmployees.mockResolvedValue({ data: [], error: null })
    mockUpsertReport.mockResolvedValue({ data: null, error: null })
    mockLoadRecentReports.mockResolvedValue({ data: [], error: null })
    mockLoadReport.mockResolvedValue({
      data: {
        data: makeReportData([
          { id: 'ing-c-1', clienteId: 'c-1', descripcion: 'Banco Exterior', monto: 100 },
          { id: 'x1', clienteId: null, descripcion: 'Extra', monto: 40 },
        ]),
      },
      error: null,
    })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('la casilla aparece solo en los ingresos manuales, no en los de cliente', async () => {
    renderView({ month: 7 })
    expect(await screen.findAllByLabelText(/Solo este mes/i)).toHaveLength(1)
  })

  it('al marcarla se guarda sola y la fila queda con soloEsteMes', async () => {
    const user = userEvent.setup()
    renderView({ month: 7 })
    await user.click(await screen.findByLabelText(/Solo este mes/i))

    await waitFor(() => expect(mockUpsertReport).toHaveBeenCalled(), { timeout: 4000 })
    const saved = mockUpsertReport.mock.calls[0][4] // solo { finanzas }
    expect(Object.keys(saved)).toEqual(['finanzas'])
    expect(saved.finanzas.ingresos.find((i) => i.id === 'x1').soloEsteMes).toBe(true)
    expect(saved.finanzas.ingresos.find((i) => i.id === 'ing-c-1').soloEsteMes).toBeUndefined()
  })

  it('readOnly: la vista queda deshabilitada y no guarda', async () => {
    renderView({ month: 7, readOnly: true })
    const casilla = await screen.findByLabelText(/Solo este mes/i)
    expect(casilla).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Guardar finanzas/i })).not.toBeInTheDocument()
    expect(screen.getByTestId('autosave-status')).toHaveTextContent('Solo lectura')
    expect(mockUpsertReport).not.toHaveBeenCalled()
  })
})

describe('FinanzasView — fecha de los gastos operativos', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-08-05T12:00:00'))
    vi.clearAllMocks()
    mockLoadPrevReport.mockResolvedValue({ data: null, error: null })
    mockLoadClients.mockResolvedValue({ data: [], error: null })
    mockLoadCompanyEmployees.mockResolvedValue({ data: [], error: null })
    mockUpsertReport.mockResolvedValue({ data: null, error: null })
    mockLoadRecentReports.mockResolvedValue({ data: [], error: null })
    const data = makeReportData([])
    // Gasto guardado antes de que existiera el campo: sin `fecha`.
    data.finanzas.gastosOperativos = [{ id: 'g1', clienteId: null, descripcion: 'taxi', monto: 10 }]
    mockLoadReport.mockResolvedValue({ data: { data }, error: null })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('el calendario abre en el mes del reporte y la fecha elegida se guarda sola', async () => {
    const user = userEvent.setup()
    renderView({ month: 7 })
    const fecha = await screen.findByLabelText('Fecha del gasto')
    expect(fecha).toHaveValue('')

    await user.click(fecha)
    expect(screen.getByText('julio 2026')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '15' }))
    expect(fecha).toHaveValue('15/07/2026')

    await waitFor(() => expect(mockUpsertReport).toHaveBeenCalled(), { timeout: 4000 })
    const [gasto] = mockUpsertReport.mock.calls[0][4].finanzas.gastosOperativos
    expect(gasto).toMatchObject({ id: 'g1', descripcion: 'taxi', monto: 10, fecha: '2026-07-15' })
  })

  it('en un reporte cerrado la fecha no se puede cambiar', async () => {
    renderView({ month: 7, closed: true })
    expect(await screen.findByLabelText('Fecha del gasto')).toBeDisabled()
  })
})

import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  loadClients: vi.fn(),
  loadMesAnterior: vi.fn(),
  loadTendencia: vi.fn(),
}))
vi.mock('../components/metricas/metricsApi', () => ({ loadClients: mocks.loadClients }))
vi.mock('../components/finanzas/libroApi', () => ({
  loadMesAnterior: mocks.loadMesAnterior,
  loadTendencia: mocks.loadTendencia,
}))

import LibroView from '../components/finanzas/LibroView'
import DashboardView from '../components/finanzas/DashboardView'
import { nuevaFila, PCTS_DEFAULT } from '../utils/finanzasLibro'

const tabla = (rol, vista) => ({ id: rol, rol, vista, titulo: rol, year: 2026, month: 11 })
const fila = (tablaId, extra) => ({ ...nuevaFila(tablaId, 1), ...extra })
const tablas = [tabla('cartera', 'relacion'), tabla('cuenta_ganancia', 'cuentas')]
const cartera = [
  fila('cartera', { id: 'c1', descripcion: 'MARCA A', montoUsd: 850, clientId: 'k1' }),
  fila('cartera', { id: 'c2', descripcion: 'MARCA B', montoUsd: 150 }),
]
const cliente = (id, name, extra) => ({ id, name, mdn_since: '2024-01-01', ...extra })

function pintar(vista, props) {
  const onCambiar = vi.fn()
  render(
    <LibroView
      vista={vista}
      companyId="co"
      year={2026}
      month={11}
      tablas={tablas}
      filas={cartera}
      pcts={PCTS_DEFAULT}
      canEdit
      onCambiar={onCambiar}
      onBorrar={vi.fn()}
      onError={vi.fn()}
      {...props}
    />,
  )
  return onCambiar
}

beforeEach(() => {
  mocks.loadClients.mockResolvedValue({
    data: [
      cliente('k1', 'MARCA A', { monthly_fee: 850 }),
      cliente('k2', 'marca b', { monthly_fee: 150 }),
      cliente('k3', 'MARCA D', { monthly_fee: '900' }),
      cliente('k4', 'CANJE', { es_intercambio: true }),
    ],
  })
  mocks.loadMesAnterior.mockResolvedValue({
    error: null,
    tablas: [tabla('cuenta_ganancia', 'cuentas')],
    filas: [fila('cuenta_ganancia', { montoUsd: 100 }), fila('cuenta_ganancia', { montoUsd: -30 })],
  })
  mocks.loadTendencia.mockResolvedValue({ tablas: [], filas: [], error: null })
})

describe('LibroView', () => {
  it('trae de Empresa solo las marcas que faltan y sin intercambio', async () => {
    const user = userEvent.setup()
    const onCambiar = pintar('relacion')
    await waitFor(() => expect(mocks.loadClients).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Traer de Empresa → Clientes' }))
    const nuevas = onCambiar.mock.calls[0][0]
    expect(nuevas).toHaveLength(1)
    expect(nuevas[0]).toMatchObject({ descripcion: 'MARCA D', montoUsd: 900, clientId: 'k3' })
  })

  it('muestra como pendiente la cartera sin cobro', () => {
    pintar('relacion')
    expect(screen.getByText('Pendiente por cobrar · $1.000,00')).toBeInTheDocument()
  })

  it('en Ganancia socio pone Ganancia y Socios lado a lado con sus encabezados', () => {
    pintar('cuentas', {
      tablas: [
        tabla('ganancia', 'distribucion'),
        tabla('socios', 'distribucion'),
        tabla('cuenta_ganancia', 'cuentas'),
      ],
      filas: [],
    })
    const titulos = screen.getAllByRole('heading').map((h) => h.textContent)
    expect(titulos).toEqual([
      'Ganancia (10%) · Bancaribe César',
      'Pago socios (18%) · Banco Plaza',
      'cuenta_ganancia',
    ])
  })

  it('hay un botón por tabla que desplaza la fila hasta ella', async () => {
    const user = userEvent.setup()
    const scrollTo = vi.fn()
    window.HTMLElement.prototype.scrollTo = scrollTo
    pintar('relacion')
    const nav = screen.getByRole('navigation', { name: 'Ir a una tabla' })
    expect(
      within(nav)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['cartera', 'Distribución de %', 'Pendiente por cobrar', 'Movimiento de cartera'])
    await user.click(within(nav).getByRole('button', { name: 'Pendiente por cobrar' }))
    expect(scrollTo).toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })
    delete window.HTMLElement.prototype.scrollTo
  })

  it('trae el saldo del mes anterior como una fila', async () => {
    const user = userEvent.setup()
    const onCambiar = pintar('cuentas')
    await user.click(screen.getByRole('button', { name: 'Traer saldo del mes anterior' }))
    await waitFor(() => expect(onCambiar).toHaveBeenCalled())
    expect(onCambiar.mock.calls[0][0][0]).toMatchObject({
      descripcion: 'SALDO ANTERIOR',
      montoUsd: 70,
    })
  })
})

describe('DashboardView', () => {
  it('calcula cartera, cobranza y pendiente desde el libro', async () => {
    render(
      <MemoryRouter>
        <DashboardView
          companyId="co"
          year={2026}
          month={11}
          tablas={tablas}
          filas={cartera}
          pcts={PCTS_DEFAULT}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('Cartera del mes')).toBeInTheDocument()
    expect(screen.getByText('0.0%')).toBeInTheDocument()
    expect(screen.getByText(/^Pendiente \$1/)).toBeInTheDocument()
    await waitFor(() => expect(mocks.loadTendencia).toHaveBeenCalledWith('co', 2026, 11))
  })
})

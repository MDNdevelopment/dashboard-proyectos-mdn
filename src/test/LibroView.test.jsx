import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'

const mocks = vi.hoisted(() => ({ loadTendencia: vi.fn() }))
vi.mock('../components/finanzas/libroApi', () => ({ loadTendencia: mocks.loadTendencia }))

import LibroView from '../components/finanzas/LibroView'
import DashboardView from '../components/finanzas/DashboardView'
import { nuevaFila, PCTS_DEFAULT } from '../utils/finanzasLibro'

const tabla = (rol, vista) => ({ id: rol, rol, vista, titulo: rol, year: 2026, month: 11 })
const fila = (tablaId, extra) => ({ ...nuevaFila(tablaId, 1), ...extra })
const tablas = [tabla('cartera', 'relacion'), tabla('cuenta_ganancia', 'cuentas')]
const cartera = [
  fila('cartera', { id: 'c1', descripcion: 'MARCA A', montoUsd: 850 }),
  fila('cartera', { id: 'c2', descripcion: 'MARCA B', montoUsd: 150 }),
]

function pintar(vista, props) {
  render(
    <LibroView
      vista={vista}
      year={2026}
      tablas={tablas}
      filas={cartera}
      pcts={PCTS_DEFAULT}
      canEdit
      onCambiar={vi.fn()}
      onBorrar={vi.fn()}
      {...props}
    />,
  )
}

const titulos = () => screen.getAllByRole('heading').map((h) => h.textContent)

beforeEach(() => {
  mocks.loadTendencia.mockResolvedValue({ tablas: [], filas: [], error: null })
})

describe('LibroView', () => {
  it('no añade paneles ni botones que la hoja no tiene', () => {
    pintar('relacion')
    expect(titulos()).toEqual(['cartera', 'Distribución de %', 'cuenta_ganancia'])
    expect(screen.queryByRole('button', { name: /Traer|Copiar/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ Tabla' })).toBeInTheDocument()
  })

  it('en Distribución Ganancia y Socios muestran solo cliente, $ y saldo', () => {
    pintar('distribucion', { tablas: [tabla('ganancia', 'distribucion')], filas: [] })
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Descripción',
      '$',
      'Saldo',
      '',
    ])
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
    expect(titulos()).toEqual([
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
    const botones = within(nav).getAllByRole('button')
    expect(botones.map((b) => b.textContent)).toEqual([
      'cartera',
      'Distribución de %',
      'cuenta_ganancia',
    ])
    await user.click(botones[1])
    expect(scrollTo).toHaveBeenCalledWith({ left: 0, behavior: 'smooth' })
    delete window.HTMLElement.prototype.scrollTo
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

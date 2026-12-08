import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { vi } from 'vitest'

const api = vi.hoisted(() => ({
  loadLibroMes: vi.fn(),
  loadTendencia: vi.fn(),
  guardarFilas: vi.fn(),
  borrarFila: vi.fn(),
  abrirMes: vi.fn(),
  guardarPcts: vi.fn(),
  crearTabla: vi.fn(),
  renombrarTabla: vi.fn(),
  borrarTabla: vi.fn(),
  loadMesAnterior: vi.fn(),
  cambiarCierre: vi.fn(),
}))
vi.mock('../components/finanzas/libroApi', () => api)
vi.mock('../components/metricas/metricsApi', () => ({
  loadClients: vi.fn().mockResolvedValue({ data: [], error: null }),
}))
vi.mock('../supabase', () => {
  const channel = { on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() }
  return { supabase: { channel: vi.fn(() => channel), removeChannel: vi.fn() } }
})
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }))

import { useAuth } from '../context/AuthContext'
import FinanzasPage from '../pages/FinanzasPage'
import { nuevaFila, PCTS_DEFAULT } from '../utils/finanzasLibro'

const libro = {
  error: null,
  tablas: [{ id: 't1', vista: 'distribucion', rol: 'gasto', titulo: 'Gastos generales', orden: 1 }],
  filas: [{ ...nuevaFila('t1', 1), id: 'f1', descripcion: 'AGUAS', montoUsd: 2 }],
  pcts: PCTS_DEFAULT,
}

function renderAt(path, can = () => true) {
  useAuth.mockReturnValue({ userProfile: { user_id: 'u-1', company_id: 'co-1' }, can })
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/finanzas/*" element={<FinanzasPage />} />
        <Route path="/" element={<div>Inicio</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  api.loadLibroMes.mockResolvedValue(libro)
  api.guardarFilas.mockResolvedValue({ error: null })
  api.loadTendencia.mockResolvedValue({ tablas: [], filas: [], error: null })
  api.abrirMes.mockResolvedValue({ error: null })
  api.cambiarCierre.mockResolvedValue({ error: null })
})

describe('FinanzasPage', () => {
  it('autoguarda solo la fila que cambió', async () => {
    const user = userEvent.setup()
    renderAt('/finanzas/distribucion?mes=2026-11')
    const celda = await screen.findByLabelText('Descripción, fila 1')
    await user.type(celda, ' 5')
    await act(() => new Promise((r) => setTimeout(r, 1200)))
    expect(api.guardarFilas).toHaveBeenCalledTimes(1)
    const [filas, ctx] = api.guardarFilas.mock.calls[0]
    expect(filas).toHaveLength(1)
    expect(filas[0]).toMatchObject({ id: 'f1', descripcion: 'AGUAS 5' })
    expect(ctx).toEqual({ companyId: 'co-1', userId: 'u-1' })
  })

  it('abrir una vista no escribe nada', async () => {
    renderAt('/finanzas/distribucion?mes=2026-11')
    await screen.findByLabelText('Descripción, fila 1')
    await act(() => new Promise((r) => setTimeout(r, 1200)))
    expect(api.guardarFilas).not.toHaveBeenCalled()
  })

  it('un mes sin libro ofrece empezarlo a quien puede llenar', async () => {
    api.loadLibroMes.mockResolvedValue({ ...libro, tablas: [], filas: [] })
    const user = userEvent.setup()
    renderAt('/finanzas?mes=2026-12')
    await user.click(await screen.findByRole('button', { name: 'Empezar este mes' }))
    expect(api.abrirMes).toHaveBeenCalledWith({ companyId: 'co-1', year: 2026, month: 12 })
  })

  it('sin finanzas.libro.manage es solo lectura', async () => {
    renderAt('/finanzas/distribucion', (c) => c !== 'finanzas.libro.manage')
    expect(await screen.findByLabelText('Descripción, fila 1')).toHaveAttribute('readonly')
    expect(screen.getByText('Solo lectura')).toBeInTheDocument()
  })

  it('la tercera pestaña lleva el nombre del mes, como en la hoja', async () => {
    renderAt('/finanzas/distribucion?mes=2026-11')
    expect(
      await screen.findByRole('button', { name: 'Ganancia socio noviembre' }),
    ).toBeInTheDocument()
  })

  it('una tab no permitida redirige a la primera permitida', async () => {
    renderAt('/finanzas/cuentas', (c) => c !== 'finanzas.cuentas')
    await screen.findByText('Cartera del mes')
    expect(screen.queryByRole('button', { name: /Ganancia socio/ })).not.toBeInTheDocument()
  })

  it('cerrar el mes pide confirmación y lo deja en solo lectura', async () => {
    const user = userEvent.setup()
    renderAt('/finanzas/distribucion?mes=2026-11')
    await screen.findByLabelText('Descripción, fila 1')
    await user.click(screen.getByRole('button', { name: 'Cerrar mes' }))
    expect(api.cambiarCierre).not.toHaveBeenCalled()
    api.loadLibroMes.mockResolvedValue({ ...libro, cerrado: true })
    await user.click(screen.getByRole('button', { name: 'Sí, cerrar' }))
    expect(api.cambiarCierre).toHaveBeenCalledWith({
      companyId: 'co-1',
      year: 2026,
      month: 11,
      cerrado: true,
    })
    expect(await screen.findByText('Mes cerrado')).toBeInTheDocument()
    expect(screen.getByLabelText('Descripción, fila 1')).toHaveAttribute('readonly')
    expect(screen.getByText('Solo lectura')).toBeInTheDocument()
  })

  it('un mes cerrado se puede reabrir con el permiso', async () => {
    api.loadLibroMes.mockResolvedValue({ ...libro, cerrado: true })
    const user = userEvent.setup()
    renderAt('/finanzas/distribucion?mes=2026-11')
    expect(await screen.findByLabelText('Descripción, fila 1')).toHaveAttribute('readonly')
    await user.click(screen.getByRole('button', { name: 'Reabrir mes' }))
    expect(api.cambiarCierre).toHaveBeenCalledWith(expect.objectContaining({ cerrado: false }))
  })

  it('sin finanzas.libro.cerrar_mes no se puede cerrar ni reabrir', async () => {
    renderAt('/finanzas/distribucion?mes=2026-11', (c) => c !== 'finanzas.libro.cerrar_mes')
    await screen.findByLabelText('Descripción, fila 1')
    expect(screen.queryByRole('button', { name: 'Cerrar mes' })).not.toBeInTheDocument()
  })
})

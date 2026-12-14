import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  updateUser: vi.fn(),
  fetchVacationsByYear: vi.fn(),
  fetchPermissionsForEmployee: vi.fn(),
  loadLines: vi.fn(),
  loadClients: vi.fn(),
  useAuth: vi.fn(),
}))

vi.mock('../supabase', () => ({
  supabase: {
    auth: { signInWithPassword: mocks.signInWithPassword, updateUser: mocks.updateUser },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        is: () => chain,
        update: () => chain,
        single: () =>
          Promise.resolve({
            data: {
              user_id: 'u1',
              first_name: 'Ana',
              last_name: 'Pérez',
              email: 'ana@mdn.com',
              hire_date: '2025-08-10',
              access_level: 1,
              admin: false,
              position: {
                position_name: 'Diseñadora',
                position_description: null,
                position_functions: [],
              },
              department: { department_name: 'Creativo' },
            },
            error: null,
          }),
        then: (res) => res({ data: [], error: null }),
      }
      return chain
    },
  },
}))
vi.mock('../context/AuthContext', () => ({ useAuth: mocks.useAuth }))
vi.mock('../lib/vacations', () => ({ fetchVacationsByYear: mocks.fetchVacationsByYear }))
vi.mock('../lib/employeePermissions', () => ({
  fetchPermissionsForEmployee: mocks.fetchPermissionsForEmployee,
}))
vi.mock('../components/metricas/metricsApi', () => ({
  loadLines: mocks.loadLines,
  loadClients: mocks.loadClients,
}))
vi.mock('../components/empresa/AvatarUpload', () => ({ default: () => <div>avatar-upload</div> }))

import MiPerfilPage from '../pages/MiPerfilPage'

function setup({ isViewingAs = false } = {}) {
  mocks.useAuth.mockReturnValue({
    userProfile: { user_id: 'u1', company_id: 'c1' },
    session: { user: { email: 'ana@mdn.com' } },
    isViewingAs,
    refreshProfile: vi.fn(),
  })
  mocks.fetchVacationsByYear.mockResolvedValue([])
  mocks.fetchPermissionsForEmployee.mockResolvedValue([])
  mocks.loadLines.mockResolvedValue({ data: [], error: null })
  mocks.loadClients.mockResolvedValue({ data: [] })
  return render(<MiPerfilPage />)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('MiPerfilPage', () => {
  it('muestra los estados vacíos de cargo, marcas, equipo, vacaciones y permisos', async () => {
    setup()
    const year = new Date().getFullYear()
    expect(await screen.findByText(/Tu cargo aún no tiene funciones cargadas/)).toBeInTheDocument()
    expect(screen.getByText('Aún no tienes marcas asignadas.')).toBeInTheDocument()
    expect(screen.getByText('Aún no estás asignado a ninguna línea.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Vacaciones y permisos' }))
    expect(screen.getByText(`Aún no tienes vacaciones asignadas en ${year}.`)).toBeInTheDocument()
    expect(
      screen.getByText(`No tienes permisos, ausencias ni reposos registrados en ${year}.`),
    ).toBeInTheDocument()
  })

  it('rechaza la clave actual incorrecta sin llamar a updateUser', async () => {
    mocks.signInWithPassword.mockResolvedValue({ error: { message: 'bad' } })
    setup()
    await screen.findByRole('button', { name: 'Cambiar contraseña' })
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }))
    await userEvent.type(screen.getByPlaceholderText('Contraseña actual'), 'mala')
    await userEvent.type(screen.getByPlaceholderText(/Contraseña nueva/), 'nuevaclave1')
    await userEvent.type(screen.getByPlaceholderText('Repite la contraseña nueva'), 'nuevaclave1')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    expect(await screen.findByText('La contraseña actual es incorrecta.')).toBeInTheDocument()
    expect(mocks.updateUser).not.toHaveBeenCalled()
  })

  it('cambia la clave cuando la actual es correcta', async () => {
    mocks.signInWithPassword.mockResolvedValue({ error: null })
    mocks.updateUser.mockResolvedValue({ error: null })
    setup()
    await screen.findByRole('button', { name: 'Cambiar contraseña' })
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }))
    await userEvent.type(screen.getByPlaceholderText('Contraseña actual'), 'vieja1234')
    await userEvent.type(screen.getByPlaceholderText(/Contraseña nueva/), 'nuevaclave1')
    await userEvent.type(screen.getByPlaceholderText('Repite la contraseña nueva'), 'nuevaclave1')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }))
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith({ password: 'nuevaclave1' }))
    expect(await screen.findByText('Contraseña actualizada.')).toBeInTheDocument()
  })

  it('oculta la sección de clave en modo "Ver como"', async () => {
    setup({ isViewingAs: true })
    await screen.findByRole('heading', { name: 'Ana Pérez' })
    expect(screen.queryByRole('button', { name: 'Cambiar contraseña' })).not.toBeInTheDocument()
  })
})

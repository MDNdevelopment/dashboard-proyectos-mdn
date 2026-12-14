import { useCallback, useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import { supabase } from '../supabase'
import { useAuth } from '../context/AuthContext'
import { loadClients, loadLines } from '../components/metricas/metricsApi'
import { fetchVacationsByYear } from '../lib/vacations'
import { fetchPermissionsForEmployee } from '../lib/employeePermissions'
import { clientsByRole } from '../utils/miPerfil'
import PerfilPagina from '../components/perfil/PerfilPagina'

// Columnas explícitas: nunca `*` (users tiene monthly_salary).
const PROFILE_SELECT =
  'user_id, first_name, last_name, email, phone_number, birth_date, hire_date, on_probation, access_level, admin, avatar_url, company_id, position:positions(position_name, position_description, position_functions), department:departments(department_name)'

/**
 * Mi perfil (/mi-perfil): la persona ve sus deberes, línea, marcas, vacaciones y permisos del
 * año, y cambia su foto y su clave. Todo se deriva de tablas existentes. En "Ver como" muestra
 * el perfil suplantado y oculta foto y clave (actuarían sobre la cuenta real).
 */
export default function MiPerfilPage() {
  const { userProfile, session, isViewingAs, refreshProfile } = useAuth()
  const userId = userProfile?.user_id
  const companyId = userProfile?.company_id
  const today = useMemo(() => new Date(), [])
  const todayKey = format(today, 'yyyy-MM-dd')
  const year = today.getFullYear()

  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    if (!userId) return
    try {
      const [profileRes, linesRes, clientsRes, vacations, permissions] = await Promise.all([
        supabase.from('users').select(PROFILE_SELECT).eq('user_id', userId).single(),
        loadLines(companyId, { includeGeneral: true, includeManagement: true }),
        loadClients(companyId),
        fetchVacationsByYear([userId], year),
        fetchPermissionsForEmployee(userId),
      ])
      if (profileRes.error) throw profileRes.error
      const lines = (linesRes.data ?? []).filter((l) => l.member_user_ids.includes(userId))
      const memberIds = [...new Set(lines.flatMap((l) => l.member_user_ids))]
      const { data: memberRows } = memberIds.length
        ? await supabase
            .from('users')
            .select('user_id, first_name, last_name, avatar_url')
            .in('user_id', memberIds)
            .is('deleted_at', null)
        : { data: [] }
      setData({
        profile: profileRes.data,
        lines,
        allLines: linesRes.data ?? [],
        members: Object.fromEntries((memberRows ?? []).map((m) => [m.user_id, m])),
        clients: clientsRes.data ?? [],
        vacations,
        permissions,
      })
      setError(null)
    } catch {
      setError('No se pudo cargar tu perfil. Recarga la página para intentar de nuevo.')
    }
  }, [userId, companyId, year])

  useEffect(() => {
    load()
  }, [load])

  const groups = useMemo(() => clientsByRole(data?.clients, userId), [data, userId])
  const lineById = useMemo(
    () => Object.fromEntries((data?.allLines ?? []).map((l) => [l.id, l])),
    [data],
  )

  if (error) return <div className="main-bg flex-1 p-8 text-[14px] text-red-600">{error}</div>
  if (!data) return <div className="main-bg flex-1 p-8 text-[14px] text-[#999]">Cargando…</div>

  const perfil = {
    profile: data.profile,
    lines: data.lines,
    members: data.members,
    groups,
    lineById,
    vacations: data.vacations,
    permissions: data.permissions,
    year,
    todayKey,
    userId,
  }
  const cuenta = {
    email: session?.user?.email ?? data.profile.email,
    canEdit: !isViewingAs,
    onAvatarChanged: async () => {
      await refreshProfile()
      await load()
    },
  }

  return (
    <div className="main-bg flex-1 overflow-y-auto">
      <div className="max-w-[1180px] mx-auto px-4 sm:px-8 pt-6 pb-16">
        <PerfilPagina perfil={perfil} cuenta={cuenta} />
      </div>
    </div>
  )
}

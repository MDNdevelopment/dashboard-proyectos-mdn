import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useAutosave } from '../hooks/useAutosave'
import { useCoalescedRefetch } from '../hooks/useCoalescedRefetch'
import { supabase } from '../supabase'
import AutosaveStatus from '../components/metricas/AutosaveStatus'
import MonthPeriodPicker, {
  thisMonthStr,
  monthStrToDate,
} from '../components/common/MonthPeriodPicker'
import CierreMes from '../components/finanzas/CierreMes'
import DashboardView from '../components/finanzas/DashboardView'
import LibroView from '../components/finanzas/LibroView'
import * as api from '../components/finanzas/libroApi'
import { filasCambiadas, fusionarFilas, PCTS_DEFAULT, VISTAS } from '../utils/finanzasLibro'

const TABS = [
  { key: 'dashboard', label: 'Dashboard', path: '/finanzas' },
  ...VISTAS.map((v) => ({ ...v, path: `/finanzas/${v.key}` })),
]

const VACIO = { tablas: [], pcts: PCTS_DEFAULT, cerrado: false }

export default function FinanzasPage() {
  const { userProfile, can = () => true } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const companyId = userProfile?.company_id
  const userId = userProfile?.user_id

  const monthStr = searchParams.get('mes') || thisMonthStr()
  const fecha = monthStrToDate(monthStr)
  const year = fecha.getFullYear()
  const month = fecha.getMonth() + 1

  const activeKey = TABS.find((t) => t.path === location.pathname)?.key ?? 'dashboard'
  // La tercera pestaña se llama como en la hoja: "Ganancia socio noviembre".
  const nombreMes = fecha.toLocaleDateString('es-VE', { month: 'long' })
  const tabs = TABS.filter((t) => can(`finanzas.${t.key}`)).map((t) =>
    t.key === 'cuentas' ? { ...t, label: `${t.label} ${nombreMes}` } : t,
  )
  const puedeCerrar = can('finanzas.libro.cerrar_mes')

  useEffect(() => {
    if (userProfile == null || can(`finanzas.${activeKey}`)) return
    const primera = TABS.find((t) => can(`finanzas.${t.key}`))
    navigate(primera ? primera.path : '/', { replace: true })
  }, [activeKey, can, navigate, userProfile])

  const [libro, setLibro] = useState(VACIO)
  const [filas, setFilas] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [abriendo, setAbriendo] = useState(false)
  // Mes cerrado: solo lectura para todos (la BD lo hace cumplir con triggers).
  const canEdit = can('finanzas.libro.manage') && !libro.cerrado

  const filasRef = useRef(filas)
  filasRef.current = filas
  const baseRef = useRef([]) // lo último que se sabe guardado, para fusionar
  const mesRef = useRef(monthStr)
  mesRef.current = monthStr
  // Escrituras en curso y contador: una recarga que se cruza con una se descarta.
  const escriturasRef = useRef({ version: 0, activas: 0, cola: Promise.resolve() })

  const escribir = useCallback((fn) => {
    const e = escriturasRef.current
    e.version++
    e.activas++
    const p = e.cola.then(fn).finally(() => {
      e.activas--
      e.version++
    })
    e.cola = p.catch(() => {})
    return p
  }, [])

  async function guardar(valor, previas) {
    const mes = monthStr
    const { error: err } = await escribir(() =>
      api.guardarFilas(filasCambiadas(valor, previas), { companyId, userId }),
    )
    if (!err && mesRef.current === mes) baseRef.current = valor
    return err ?? null
  }

  const { status, reset, retry } = useAutosave({
    value: filas,
    enabled: canEdit && !loading,
    onSave: guardar,
    contextKey: monthStr,
  })

  const cargar = useCallback(
    async (inicial) => {
      if (!companyId) return false
      const antes = escriturasRef.current.version
      const res = await api.loadLibroMes(companyId, year, month)
      if (mesRef.current !== monthStr) return true
      if (res.error) {
        setError('No se pudo cargar el libro de este mes.')
        if (inicial) setLoading(false)
        return true
      }
      setLibro({ tablas: res.tablas, pcts: res.pcts, cerrado: res.cerrado })
      const e = escriturasRef.current
      if (!inicial && (e.activas > 0 || e.version !== antes)) return false
      // Las filas de una tabla que otro eliminó no se conservan: no podrían guardarse.
      const ids = new Set(res.tablas.map((t) => t.id))
      const siguientes = inicial
        ? res.filas
        : fusionarFilas(filasRef.current, baseRef.current, res.filas).filter((f) =>
            ids.has(f.tablaId),
          )
      baseRef.current = res.filas
      reset(res.filas)
      setFilas(siguientes)
      if (inicial) setLoading(false)
      return true
    },
    [companyId, year, month, monthStr, reset],
  )

  useEffect(() => {
    setLoading(true)
    setError(null)
    setLibro(VACIO)
    setFilas([])
    baseRef.current = []
    reset(null)
    cargar(true)
  }, [cargar, reset])

  const recargar = useCoalescedRefetch(async () => {
    if (!(await cargar(false))) recargar()
  })

  useEffect(() => {
    if (!companyId) return
    const channel = supabase.channel('finanzas-libro')
    for (const table of ['fin_libro_tablas', 'fin_libro_filas', 'fin_libro_meses']) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => recargar())
    }
    channel.subscribe()
    return () => {
      recargar.cancel()
      supabase.removeChannel(channel)
    }
  }, [companyId, monthStr, recargar])

  if (!userProfile) return null

  const onCambiar = (cambiadas) =>
    setFilas((actuales) => {
      const porId = new Map(cambiadas.map((f) => [f.id, f]))
      const mezcla = actuales.map((f) => porId.get(f.id) ?? f)
      const existentes = new Set(actuales.map((f) => f.id))
      return [...mezcla, ...cambiadas.filter((f) => !existentes.has(f.id))]
    })

  async function ejecutar(promesa, mensaje) {
    setError(null)
    const { error: err } = await promesa
    if (err) setError(mensaje)
    await cargar(false)
  }

  function onBorrar(fila) {
    const sin = (lista) => lista.filter((f) => f.id !== fila.id)
    baseRef.current = sin(baseRef.current)
    // Una carta borrada deja de contar en los cobros que la tenían marcada.
    setFilas((actuales) =>
      sin(actuales).map((f) =>
        f.carteraIds.includes(fila.id)
          ? { ...f, carteraIds: f.carteraIds.filter((id) => id !== fila.id) }
          : f,
      ),
    )
    escribir(() => api.borrarFila(fila.id)).then(({ error: err }) => {
      if (err) {
        setError('No se pudo eliminar la fila.')
        cargar(false)
      }
    })
  }

  async function onAbrirMes() {
    setAbriendo(true)
    await ejecutar(api.abrirMes({ companyId, year, month }), 'No se pudo abrir el mes.')
    setAbriendo(false)
  }

  async function onCambiarCierre(cerrado) {
    await ejecutar(
      api.cambiarCierre({ companyId, year, month, cerrado }),
      cerrado ? 'No se pudo cerrar el mes.' : 'No se pudo reabrir el mes.',
    )
  }

  const orden = () => libro.tablas.reduce((m, t) => Math.max(m, Number(t.orden)), 0) + 1

  const vistaProps = {
    companyId,
    year,
    month,
    tablas: libro.tablas,
    filas,
    pcts: libro.pcts,
  }

  return (
    <div className="main-bg min-h-full p-4 md:p-6">
      {/* El libro usa todo el ancho: sus tablas van en columnas. */}
      <div className={`min-w-0 space-y-4 ${activeKey === 'dashboard' ? 'max-w-6xl mx-auto' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[24px] font-bold text-[#111]">Finanzas</h1>
          <div className="flex flex-wrap items-center gap-3">
            {!loading && libro.tablas.length > 0 && (
              <CierreMes
                key={monthStr}
                cerrado={libro.cerrado}
                nombreMes={`${nombreMes} ${year}`}
                puedeCerrar={puedeCerrar}
                ocupado={status === 'pending' || status === 'saving'}
                onCambiar={onCambiarCierre}
              />
            )}
            <MonthPeriodPicker
              value={monthStr}
              onChange={(next) =>
                setSearchParams((prev) => {
                  const p = new URLSearchParams(prev)
                  p.set('mes', next)
                  return p
                })
              }
            />
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => navigate({ pathname: t.path, search: location.search })}
              aria-current={t.key === activeKey ? 'page' : undefined}
              className={`px-4 py-2 rounded-xl text-[14px] font-semibold whitespace-nowrap ${
                t.key === activeKey ? 'bg-[#FFB800] text-[#111]' : 'text-[#666] hover:bg-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {error && (
          <p role="alert" className="text-[13px] text-red-600">
            {error}
          </p>
        )}

        {loading ? (
          <p className="text-[14px] text-[#888]">Cargando…</p>
        ) : libro.tablas.length === 0 ? (
          <div className="bg-white border border-[#e0ddd4] rounded-2xl p-8 text-center">
            <p className="text-[15px] text-[#555] mb-4">Este mes todavía no tiene libro.</p>
            {canEdit && (
              <button
                type="button"
                onClick={onAbrirMes}
                disabled={abriendo}
                className="px-4 py-2 rounded-xl bg-[#FFB800] text-[#111] font-bold text-[14px] disabled:opacity-50"
              >
                {abriendo ? 'Preparando…' : 'Empezar este mes'}
              </button>
            )}
          </div>
        ) : activeKey === 'dashboard' ? (
          <DashboardView {...vistaProps} />
        ) : (
          <>
            <LibroView
              key={`${activeKey}-${monthStr}`}
              {...vistaProps}
              vista={activeKey}
              canEdit={canEdit}
              onCambiar={onCambiar}
              onBorrar={onBorrar}
              onGuardarPcts={(pcts) =>
                ejecutar(
                  api.guardarPcts({ companyId, year, month, pcts }),
                  'No se pudo guardar el %.',
                )
              }
              onCrearTabla={(vista, titulo) =>
                ejecutar(
                  api.crearTabla({ companyId, year, month, vista, titulo, orden: orden() }),
                  'No se pudo crear la tabla.',
                )
              }
              onRenombrarTabla={(id, titulo) =>
                ejecutar(api.renombrarTabla(id, titulo), 'No se pudo renombrar la tabla.')
              }
              onBorrarTabla={(id) => ejecutar(api.borrarTabla(id), 'No se pudo eliminar la tabla.')}
            />
            <AutosaveStatus status={status} onRetry={retry} readOnly={!canEdit} />
          </>
        )}
      </div>
    </div>
  )
}

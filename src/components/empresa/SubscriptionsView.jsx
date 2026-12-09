import { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '../../supabase'
import { useAuth } from '../../context/AuthContext'
import { fetchSubscriptions, deleteSubscription } from '../../lib/subscriptions'
import { loadCompanyEmployees, loadLines } from '../metricas/metricsApi'
import { activeEmployees } from '../../lib/employees'
import FilterBar, { FilterField } from '../common/FilterBar'
import StatusPill from '../common/StatusPill'
import ConfirmDeleteDialog from '../common/ConfirmDeleteDialog'
import SubscriptionModal from './SubscriptionModal'
import {
  FREQUENCIES,
  STATUS_META,
  SERVICE_TYPES,
  nextBillingDate,
  daysUntil,
  dueWithin,
  formatAmount,
  missingInfo,
  monthlyEquivalent,
  isLoyalty,
  teamSplit,
} from '../../utils/subscriptions'

const SERVICE_TYPE_LABELS = Object.fromEntries(SERVICE_TYPES.map((t) => [t.key, t.label]))
const LABEL = 'text-[11px] font-mono font-bold tracking-[0.08em] uppercase text-[#999]'
const STATUS_ORDER = { activa: 0, pausada: 1, cancelada: 2 }

function todayKey() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function formatDate(key) {
  const [y, m, d] = key.split('-')
  return `${d}/${m}/${y}`
}

function whenLabel(days) {
  if (days === 0) return 'hoy'
  if (days === 1) return 'mañana'
  return `en ${days} días`
}

/** Activas primero, luego pausadas y canceladas; dentro de cada estado, por nombre. */
function byStatusThenName(a, b) {
  return (
    (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) ||
    a.name.localeCompare(b.name, 'es')
  )
}

/**
 * Empresa → Suscripciones: servicios recurrentes que paga la agencia. Es solo registro:
 * NO alimenta Finanzas ni el reporte de las líneas (aviso fijo arriba).
 *
 * El total MDN (activas en USD, sin Loyalty) se reparte en partes iguales entre los teams
 * operativos (`loadLines`: sin la línea general ni la de gerencia). Las Loyalty se listan
 * aparte y no entran en el reparto.
 */
export default function SubscriptionsView({ companyId, canManage = false }) {
  const { userProfile } = useAuth()
  const [subs, setSubs] = useState([])
  const [employees, setEmployees] = useState([])
  const [teams, setTeams] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editModal, setEditModal] = useState(undefined) // undefined=cerrado, null=crear, obj=editar
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [ownerFilter, setOwnerFilter] = useState('')
  const [dueFilter, setDueFilter] = useState('') // '' | '7d'

  const load = useCallback(async () => {
    if (!companyId) return
    try {
      const [list, { data: emps }, { data: lineList }] = await Promise.all([
        fetchSubscriptions(companyId),
        loadCompanyEmployees(companyId),
        loadLines(companyId),
      ])
      setSubs(list)
      setTeams(lineList ?? [])
      setEmployees(activeEmployees(emps ?? []))
      setError(null)
    } catch (err) {
      setError(err.message ?? 'No se pudieron cargar las suscripciones.')
    } finally {
      setLoading(false)
    }
  }, [companyId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const channel = supabase
      .channel('empresa-suscripciones-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'company_subscriptions' },
        () => {
          load()
        },
      )
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [load])

  const today = todayKey()
  const employeeName = useMemo(
    () =>
      Object.fromEntries(
        employees.map((e) => [e.user_id, [e.first_name, e.last_name].filter(Boolean).join(' ')]),
      ),
    [employees],
  )

  const split = useMemo(() => teamSplit(subs, teams.length), [subs, teams.length])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return subs
      .filter((s) => !q || s.name.toLowerCase().includes(q))
      .filter((s) => !statusFilter || s.status === statusFilter)
      .filter((s) => !typeFilter || s.service_type === typeFilter)
      .filter((s) => !ownerFilter || s.owner_user_id === ownerFilter)
      .filter((s) => dueFilter !== '7d' || dueWithin(s, today))
      .sort(byStatusThenName)
  }, [subs, search, statusFilter, typeFilter, ownerFilter, dueFilter, today])

  const mdnRows = filtered.filter((s) => !isLoyalty(s))
  const loyaltyRows = filtered.filter(isLoyalty)

  const activeCount = subs.filter((s) => s.status === 'activa').length
  const mdnActiveCount = subs.filter(
    (s) => s.status === 'activa' && s.currency === 'USD' && !isLoyalty(s),
  ).length
  const loyaltyActiveCount = subs.filter((s) => s.status === 'activa' && isLoyalty(s)).length
  const dueSoon = subs.filter((s) => dueWithin(s, today)).length
  const hasFilters = search || statusFilter || typeFilter || ownerFilter || dueFilter

  const cardClass = (on) =>
    `text-left bg-white rounded-xl border p-4 transition-colors ${
      on ? 'border-[#FFB800]' : 'border-[#e0ddd4] hover:border-[#ccc]'
    }`

  function handleSaved(saved) {
    setSubs((prev) =>
      prev.some((s) => s.id === saved.id)
        ? prev.map((s) => (s.id === saved.id ? saved : s))
        : [...prev, saved],
    )
  }

  async function handleDelete() {
    if (!confirmDelete) return
    setDeleting(true)
    try {
      await deleteSubscription(confirmDelete.id)
      setSubs((prev) => prev.filter((s) => s.id !== confirmDelete.id))
      setConfirmDelete(null)
    } catch (err) {
      setError(err.message ?? 'No se pudo eliminar la suscripción.')
    } finally {
      setDeleting(false)
    }
  }

  function renderRow(sub) {
    const next = nextBillingDate(sub, today)
    const days = next ? daysUntil(next, today) : null
    const missing = missingInfo(sub)
    const step = FREQUENCIES[sub.frequency]?.months ?? 1
    const inactive = sub.status !== 'activa'
    return (
      <div
        key={sub.id}
        className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 ${
          missing.length > 0 ? 'bg-[#fff8e6] border-l-4 border-[#FFB800]' : ''
        } ${inactive ? 'opacity-60' : ''}`}
      >
        <div className="min-w-[200px] flex-1">
          <div className="flex items-center gap-2">
            <p className="text-[15px] font-semibold text-[#111]">{sub.name}</p>
            <StatusPill value={sub.status} meta={STATUS_META} size="sm" />
          </div>
          <p className="text-[12.5px] text-[#888]">
            {SERVICE_TYPE_LABELS[sub.service_type] ?? sub.service_type}
            {sub.owner_user_id && employeeName[sub.owner_user_id]
              ? ` · ${employeeName[sub.owner_user_id]}`
              : ''}
          </p>
          {sub.account_email && (
            <p className="text-[12.5px] text-[#888] truncate">{sub.account_email}</p>
          )}
          {sub.comment && <p className="text-[13px] text-[#555] mt-0.5">{sub.comment}</p>}
        </div>
        <div className="min-w-[90px] text-[13px] font-mono text-[#555]">
          {sub.card_last4 ? (
            `•••• ${sub.card_last4}`
          ) : sub.status === 'cancelada' ? (
            '—'
          ) : (
            <span className="font-semibold text-[#8a6600]">Sin tarjeta</span>
          )}
        </div>
        <div className="min-w-[130px] text-[13px]">
          {next ? (
            <>
              <p className="font-mono text-[#111]">{formatDate(next)}</p>
              <p className={days <= 7 ? 'text-[#e65100] font-semibold' : 'text-[#888]'}>
                {whenLabel(days)}
              </p>
            </>
          ) : sub.status === 'activa' && sub.billing_day == null ? (
            <p className="font-semibold text-[#8a6600]">Fecha por confirmar</p>
          ) : (
            <p className="text-[#bbb]">Sin cobro</p>
          )}
        </div>
        <div className="text-right min-w-[130px]">
          <p className="text-[15px] font-bold font-mono text-[#111]">
            {formatAmount(monthlyEquivalent(sub), sub.currency)}
          </p>
          <p className="text-[12px] text-[#888]">
            {step === 1
              ? 'Mensual'
              : `${FREQUENCIES[sub.frequency].label} ${formatAmount(sub.amount, sub.currency)} ÷ ${step}`}
          </p>
        </div>
        {canManage && (
          <div className="flex gap-2 w-[100px] justify-end">
            <button
              type="button"
              onClick={() => setEditModal(sub)}
              className="text-[13px] font-semibold text-[#666] hover:text-[#111]"
            >
              Editar
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(sub)}
              className="text-[13px] font-semibold text-red-600 hover:text-red-800"
            >
              Eliminar
            </button>
          </div>
        )}
      </div>
    )
  }

  function renderGroup({ title, hint, rows, totalLabel, total, testId }) {
    if (rows.length === 0) return null
    return (
      <section data-testid={testId} className="space-y-2">
        <div className="flex items-baseline justify-between gap-3 px-1">
          <h3 className="text-[15px] font-bold text-[#111]">{title}</h3>
          {hint && <p className="text-[12.5px] text-[#888]">{hint}</p>}
        </div>
        <div className="bg-white rounded-xl border border-[#e0ddd4] overflow-hidden">
          <div className="hidden md:flex items-center gap-x-4 px-4 py-2 bg-[#1a1a1a]">
            <span className="flex-1 min-w-[200px] text-[11px] font-mono font-bold uppercase tracking-[0.08em] text-[#FFB800]">
              Suscripción
            </span>
            <span className="min-w-[90px] text-[11px] font-mono font-bold uppercase tracking-[0.08em] text-[#FFB800]">
              Tarjeta
            </span>
            <span className="min-w-[130px] text-[11px] font-mono font-bold uppercase tracking-[0.08em] text-[#FFB800]">
              Próximo cobro
            </span>
            <span className="min-w-[130px] text-right text-[11px] font-mono font-bold uppercase tracking-[0.08em] text-[#FFB800]">
              Monto mensual
            </span>
            {canManage && <span className="w-[100px]" />}
          </div>
          <div className="divide-y divide-[#eeebe0]">{rows.map(renderRow)}</div>
          <div className="flex items-center justify-between px-4 py-2.5 bg-[#FFB800]">
            <span className="text-[13.5px] font-bold text-[#111]">{totalLabel}</span>
            <span className="text-[15px] font-bold font-mono text-[#111]">
              {formatAmount(total, 'USD')}
            </span>
          </div>
        </div>
      </section>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="w-5 h-5 border-2 border-[#FFB800] border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="px-4 py-3 rounded-xl bg-[#fff8e6] border border-[#f0dfae] text-[13.5px] text-[#8a6600]">
        <strong>Finanzas:</strong> estos cobros aún no se reflejan en Finanzas ni en el reporte de
        cada team: el monto por team de abajo es la referencia para cargarlo a mano.
      </div>

      {error && (
        <div className="px-3 py-2 rounded-lg bg-red-50 text-red-700 text-[13px]">{error}</div>
      )}

      <div
        className="bg-white rounded-xl border border-[#e0ddd4] p-4 space-y-4"
        data-testid="reparto-teams"
      >
        <p className={LABEL}>Reparto mensual MDN por team (USD)</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-lg border border-[#e8e5db] bg-[#faf9f5] px-4 py-3">
            <p className="text-[12.5px] text-[#555]">Total de suscripciones MDN</p>
            <p className="text-[22px] font-bold font-mono text-[#111]">
              {formatAmount(split.mdnTotal, 'USD')}
            </p>
            <p className="text-[12px] text-[#888]">{mdnActiveCount} activas · sin Loyalty</p>
          </div>
          <div className="rounded-lg border border-[#e8e5db] bg-[#faf9f5] px-4 py-3">
            <p className="text-[12.5px] text-[#555]">Dividido entre</p>
            <p className="text-[22px] font-bold font-mono text-[#111]">÷ {split.teamCount}</p>
            <p className="text-[12px] text-[#888] truncate">
              {teams.length > 0 ? teams.map((t) => t.name).join(', ') : 'Sin teams operativos'}
            </p>
          </div>
          <div className="rounded-lg bg-[#FFB800] px-4 py-3">
            <p className="text-[12.5px] font-semibold text-[#111]">Monto a cargar por team</p>
            <p className="text-[22px] font-bold font-mono text-[#111]">
              {formatAmount(split.perTeam, 'USD')}
            </p>
            <p className="text-[12px] text-[#5a4500]">mensual, partes iguales</p>
          </div>
        </div>

        {teams.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {teams.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#e8e5db]"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ background: t.color || '#bbb' }}
                  />
                  <span className="text-[13.5px] text-[#333] truncate">{t.name}</span>
                </span>
                <span className="text-[14px] font-bold font-mono text-[#111]">
                  {formatAmount(split.perTeam, 'USD')}
                </span>
              </div>
            ))}
          </div>
        )}

        {(split.roundingDiff !== 0 || split.otherCurrencies > 0) && (
          <div className="text-[12px] text-[#888] space-y-0.5">
            {split.roundingDiff !== 0 && (
              <p>
                Por redondeo a centavos, {split.teamCount} × {formatAmount(split.perTeam, 'USD')} ={' '}
                {formatAmount(split.perTeam * split.teamCount, 'USD')} (
                {split.roundingDiff > 0 ? '+' : '−'}
                {formatAmount(Math.abs(split.roundingDiff), 'USD')} frente al total).
              </p>
            )}
            {split.otherCurrencies > 0 && (
              <p>
                {split.otherCurrencies} suscripción(es) activa(s) en otra moneda no entran en el
                reparto.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          aria-pressed={typeFilter === 'loyalty'}
          onClick={() => setTypeFilter(typeFilter === 'loyalty' ? '' : 'loyalty')}
          className={cardClass(typeFilter === 'loyalty')}
        >
          <p className={LABEL}>Loyalty (aparte)</p>
          <p className="text-[20px] font-bold text-[#111] font-mono mt-1">
            {formatAmount(split.loyaltyTotal, 'USD')}
          </p>
          <p className="text-[12px] text-[#888]">
            {loyaltyActiveCount} marcas · no entran en el reparto
          </p>
        </button>
        <button
          type="button"
          aria-pressed={statusFilter === 'activa'}
          onClick={() => setStatusFilter(statusFilter === 'activa' ? '' : 'activa')}
          className={cardClass(statusFilter === 'activa')}
        >
          <p className={LABEL}>Activas</p>
          <p className="text-[20px] font-bold text-[#111] font-mono mt-1">{activeCount}</p>
        </button>
        <button
          type="button"
          aria-pressed={dueFilter === '7d'}
          onClick={() => setDueFilter(dueFilter === '7d' ? '' : '7d')}
          className={cardClass(dueFilter === '7d')}
        >
          <p className={LABEL}>Cobran en 7 días</p>
          <p className="text-[20px] font-bold text-[#111] font-mono mt-1">{dueSoon}</p>
        </button>
      </div>

      <div className="flex items-end justify-between gap-4">
        <div className="flex-1">
          <FilterBar
            cols={5}
            onClear={
              hasFilters
                ? () => {
                    setSearch('')
                    setStatusFilter('')
                    setTypeFilter('')
                    setOwnerFilter('')
                    setDueFilter('')
                  }
                : undefined
            }
          >
            <FilterField label="Buscar">
              <input
                className="input-base text-[14px] py-1.5 w-full"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Servicio…"
              />
            </FilterField>
            <FilterField label="Estado">
              <select
                className="input-base text-[14px] py-1.5 w-full"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">Todos</option>
                {Object.entries(STATUS_META).map(([key, s]) => (
                  <option key={key} value={key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField label="Tipo de servicio">
              <select
                className="input-base text-[14px] py-1.5 w-full"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="">Todos</option>
                {SERVICE_TYPES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField label="Responsable">
              <select
                className="input-base text-[14px] py-1.5 w-full"
                value={ownerFilter}
                onChange={(e) => setOwnerFilter(e.target.value)}
              >
                <option value="">Todos</option>
                {employees.map((e) => (
                  <option key={e.user_id} value={e.user_id}>
                    {employeeName[e.user_id]}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField label="Próximo cobro">
              <select
                className="input-base text-[14px] py-1.5 w-full"
                value={dueFilter}
                onChange={(e) => setDueFilter(e.target.value)}
              >
                <option value="">Cualquiera</option>
                <option value="7d">En 7 días</option>
              </select>
            </FilterField>
          </FilterBar>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setEditModal(null)}
            className="shrink-0 px-4 py-2 bg-[#FFB800] text-[#111] rounded-xl text-[14px] font-bold hover:bg-[#e6a600] transition-colors"
          >
            + Nueva
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#e0ddd4] p-10 text-center">
          <p className="text-[15px] text-[#888]">
            {subs.length === 0
              ? 'Aún no hay suscripciones registradas.'
              : 'Ninguna suscripción coincide con los filtros.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {renderGroup({
            title: 'Suscripciones MDN',
            hint: 'Se reparten entre los teams',
            rows: mdnRows,
            totalLabel: 'TOTAL MDN',
            total: split.mdnTotal,
            testId: 'grupo-mdn',
          })}
          {renderGroup({
            title: 'Loyalty',
            hint: 'Suscripciones de marcas · no entran en el reparto',
            rows: loyaltyRows,
            totalLabel: 'TOTAL LOYALTY',
            total: split.loyaltyTotal,
            testId: 'grupo-loyalty',
          })}
        </div>
      )}

      {editModal !== undefined && (
        <SubscriptionModal
          companyId={companyId}
          userId={userProfile?.user_id}
          employees={employees}
          subscription={editModal}
          onClose={() => setEditModal(undefined)}
          onSaved={handleSaved}
        />
      )}

      {confirmDelete && (
        <ConfirmDeleteDialog
          itemName={confirmDelete.name}
          itemLabel="suscripción"
          message={`Se eliminará "${confirmDelete.name}" y su registro. Si solo dejó de usarse, mejor márcala como cancelada para conservar el historial.`}
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(null)}
          confirming={deleting}
        />
      )}
    </div>
  )
}

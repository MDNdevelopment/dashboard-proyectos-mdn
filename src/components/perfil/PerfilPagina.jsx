import { useMemo, useState } from 'react'
import { PERMISSION_TYPES } from '../../utils/employeePermissions'
import { resolveVacationStatus, vacationDays } from '../../utils/employeeCalendar'
import {
  availableYears,
  nextVacation,
  permissionsInYear,
  shortDate,
  tenureLabel,
  vacationsInYear,
} from '../../utils/miPerfil'
import CuentaAcciones from './CuentaAcciones'
import EstadoVacacion from './EstadoVacacion'
import FotoPerfil from './FotoPerfil'
import { colorFor, fmtDate, initialsOf } from './constantesPerfil'

const TABS = [
  { id: 'trabajo', label: 'Mi trabajo' },
  { id: 'tiempo', label: 'Vacaciones y permisos' },
]

const sectionTitle = 'text-[17px] font-bold text-[#111] mb-3'
const emptyText = 'text-[15px] text-[#8a8676]'

function Dato({ label, children }) {
  if (!children) return null
  return (
    <div>
      <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#999] mb-0.5">
        {label}
      </dt>
      <dd className="text-[14.5px] text-[#222] break-words">{children}</dd>
    </div>
  )
}

/** Columna izquierda: quién eres y tus datos de contacto. */
function Resumen({ perfil, cuenta }) {
  const { profile, lines, todayKey } = perfil
  const color = lines[0]?.color ?? '#FFB800'
  const fullName = `${profile.first_name ?? ''} ${profile.last_name ?? ''}`.trim()
  const tenure = tenureLabel(profile.hire_date, todayKey)
  return (
    <aside className="lg:sticky lg:top-6">
      <div className="flex flex-col items-center lg:items-start text-center lg:text-left">
        <div
          className="rounded-full p-[3px] bg-[#f2f0e8]"
          style={{ boxShadow: `0 0 0 3px ${color}` }}
        >
          <FotoPerfil profile={profile} size={112} color={color} />
        </div>
        <h1 className="text-[26px] font-bold text-[#111] leading-tight tracking-tight mt-4">
          {fullName}
        </h1>
        {profile.position?.position_name && (
          <p className="text-[16px] text-[#555] mt-0.5">{profile.position.position_name}</p>
        )}
        {profile.department?.department_name && (
          <p className="text-[14px] text-[#999]">{profile.department.department_name}</p>
        )}
        <div className="flex flex-wrap justify-center lg:justify-start gap-2 mt-3">
          {lines.map((line) => (
            <span
              key={line.id}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[13px] font-semibold"
              style={{ background: `${line.color}1f`, color: line.color }}
            >
              {line.name}
            </span>
          ))}
          {profile.on_probation && (
            <span className="px-3 py-1 rounded-full text-[13px] font-semibold bg-[#fff3e0] text-[#e65100]">
              En prueba
            </span>
          )}
        </div>
      </div>

      <dl className="mt-6 pt-5 border-t border-[#d9d5c6] space-y-3.5 text-left">
        <Dato label="Correo">{profile.email}</Dato>
        <Dato label="Teléfono">{profile.phone_number}</Dato>
        <Dato label="Cumpleaños">{profile.birth_date && fmtDate(profile.birth_date)}</Dato>
        <Dato label="En MDN desde">
          {profile.hire_date && (
            <>
              {fmtDate(profile.hire_date)}
              {tenure && <span className="text-[#999]"> · {tenure}</span>}
            </>
          )}
        </Dato>
      </dl>

      <CuentaAcciones profile={profile} {...cuenta} stacked className="mt-5" />
    </aside>
  )
}

function Deberes({ profile }) {
  const description = profile.position?.position_description
  const functions = profile.position?.position_functions ?? []
  return (
    <section>
      <h2 className={sectionTitle}>Mis deberes</h2>
      {!description && functions.length === 0 ? (
        <p className={emptyText}>Tu cargo aún no tiene funciones cargadas. Pídeselas a RRHH.</p>
      ) : (
        <>
          {description && (
            <p className="text-[15px] text-[#555] leading-relaxed mb-3">{description}</p>
          )}
          <ul className="space-y-2.5">
            {functions.map((fn, i) => (
              <li key={i} className="flex gap-3 text-[15px] text-[#222] leading-snug">
                <span className="w-1.5 h-1.5 rounded-full bg-[#FFB800] flex-shrink-0 mt-[8px]" />
                {fn}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function Marcas({ perfil }) {
  const { groups, lineById } = perfil
  return (
    <section>
      <h2 className={sectionTitle}>Mis marcas</h2>
      {groups.length === 0 ? (
        <p className={emptyText}>Aún no tienes marcas asignadas.</p>
      ) : (
        <div className="space-y-5">
          {groups.map((group) => (
            <div key={group.key}>
              <p className="text-[13px] font-semibold text-[#888] mb-2">
                {group.label}{' '}
                <span className="font-mono font-normal">· {group.clients.length}</span>
              </p>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                {group.clients.map((client) => {
                  const line = lineById[client.line_id]
                  return (
                    <li key={client.id} className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-[13px] font-bold text-white overflow-hidden flex-shrink-0"
                        style={{ background: client.logo_url ? '#fff' : colorFor(client.name) }}
                      >
                        {client.logo_url ? (
                          <img
                            src={client.logo_url}
                            alt=""
                            className="w-full h-full object-contain p-1"
                          />
                        ) : (
                          initialsOf(client.name)
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[15px] text-[#222] truncate">
                          {client.name}
                        </span>
                        {line && (
                          <span className="block text-[12.5px] text-[#999] truncate">
                            {line.name}
                          </span>
                        )}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Equipo({ perfil }) {
  const { lines, members, userId } = perfil
  return (
    <section>
      <h2 className={sectionTitle}>{lines.length > 1 ? 'Mis equipos' : 'Mi equipo'}</h2>
      {lines.length === 0 ? (
        <p className={emptyText}>Aún no estás asignado a ninguna línea.</p>
      ) : (
        <div className="space-y-5">
          {lines.map((line) => {
            const people = line.member_user_ids
              .filter((id) => id !== userId && members[id])
              .map((id) => members[id])
              .sort((a, b) =>
                a.user_id === line.lead_user_id ? -1 : b.user_id === line.lead_user_id ? 1 : 0,
              )
            return (
              <div key={line.id}>
                <p className="flex items-center gap-2 text-[13px] font-semibold text-[#888] mb-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: line.color }} />
                  {line.name}
                </p>
                {people.length === 0 ? (
                  <p className={emptyText}>Eres la única persona de esta línea.</p>
                ) : (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
                    {people.map((p) => (
                      <li key={p.user_id} className="flex items-center gap-3 min-w-0">
                        <FotoPerfil profile={p} size={36} color="#999" />
                        <span className="min-w-0">
                          <span className="block text-[15px] text-[#222] truncate">
                            {p.first_name} {p.last_name}
                          </span>
                          {p.user_id === line.lead_user_id && (
                            <span className="block text-[12.5px] text-[#8a6600]">
                              Jefa de línea
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/** Flechas ‹ 2026 › para moverse entre años, y un atajo para volver al año actual. */
function SelectorAnio({ years, year, currentYear, onChange }) {
  const i = years.indexOf(year)
  const flecha =
    'px-3.5 py-1.5 text-[18px] leading-none text-[#555] hover:text-[#111] disabled:opacity-30 disabled:hover:text-[#555]'
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="inline-flex items-center rounded-lg border border-[#e0ddd4] bg-white">
        <button
          type="button"
          aria-label="Año anterior"
          disabled={i <= 0}
          onClick={() => onChange(years[i - 1])}
          className={flecha}
        >
          ‹
        </button>
        <span
          aria-live="polite"
          className="min-w-[4rem] px-2 text-center font-mono text-[16px] font-semibold text-[#111]"
        >
          {year}
        </span>
        <button
          type="button"
          aria-label="Año siguiente"
          disabled={i >= years.length - 1}
          onClick={() => onChange(years[i + 1])}
          className={flecha}
        >
          ›
        </button>
      </div>
      {year !== currentYear && (
        <button
          type="button"
          onClick={() => onChange(currentYear)}
          className="text-[14px] font-semibold text-[#8a6600] hover:underline"
        >
          Volver a {currentYear}
        </button>
      )}
    </div>
  )
}

function Vacaciones({ perfil, year, onChangeYear }) {
  const { vacations, year: currentYear, todayKey } = perfil
  const rows = vacationsInYear(vacations, year)
    .map((v) => ({ v, status: resolveVacationStatus(v.status, v.end_date, todayKey) }))
    .filter((r) => r.status)
  // La próxima vacación se busca en todos los años: así, en diciembre, se avisa de las que ya
  // están asignadas para enero del año siguiente.
  const next = year === currentYear ? nextVacation(vacations, todayKey) : null
  const nextYear = next ? Number(next.vacation.start_date.slice(0, 4)) : null
  const fecha = (k) => `${shortDate(k)} ${k.slice(0, 4)}`
  return (
    <section>
      <h2 className={sectionTitle}>Vacaciones {year}</h2>
      {next && (
        <p className="text-[15px] text-[#555] mb-3">
          {next.daysUntil > 0
            ? `Tus próximas vacaciones empiezan en ${next.daysUntil} ${next.daysUntil === 1 ? 'día' : 'días'} (${fecha(next.vacation.start_date)}).`
            : 'Estás de vacaciones ahora.'}
          {nextYear !== year && (
            <>
              {' '}
              <button
                type="button"
                onClick={() => onChangeYear(nextYear)}
                className="font-semibold text-[#8a6600] underline underline-offset-2"
              >
                Ver {nextYear}
              </button>
            </>
          )}
        </p>
      )}
      {rows.length === 0 ? (
        <p className={emptyText}>Aún no tienes vacaciones asignadas en {year}.</p>
      ) : (
        <ul className="divide-y divide-[#ece9df] border-y border-[#ece9df]">
          {rows.map(({ v, status }) => {
            const days = vacationDays(v.start_date, v.end_date)
            return (
              <li key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5">
                <span className="text-[15px] font-medium text-[#222]">
                  {fecha(v.start_date)} → {fecha(v.end_date)}
                </span>
                <span className="text-[14px] text-[#999]">
                  {days} {days === 1 ? 'día' : 'días'}
                </span>
                <span className="ml-auto">
                  <EstadoVacacion status={status} />
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Permisos({ perfil, year }) {
  const { permissions } = perfil
  const rows = permissionsInYear(permissions, year)
  return (
    <section>
      <h2 className={sectionTitle}>Permisos {year}</h2>
      {rows.length === 0 ? (
        <p className={emptyText}>No tienes permisos, ausencias ni reposos registrados en {year}.</p>
      ) : (
        <ul className="divide-y divide-[#ece9df] border-y border-[#ece9df]">
          {rows.map((row) => {
            const meta = PERMISSION_TYPES[row.type]
            return (
              <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3.5">
                <span
                  className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${meta?.dot ?? 'bg-[#bbb]'}`}
                />
                <span className="text-[15px] font-medium text-[#222]">
                  {meta?.label ?? row.type}
                </span>
                <span className="text-[14px] text-[#777]">
                  {shortDate(row.start_date)}
                  {row.end_date !== row.start_date && ` → ${shortDate(row.end_date)}`}
                  {row.event_time && ` · ${row.event_time.slice(0, 5)}`}
                </span>
                {row.reason && (
                  <span className="ml-auto text-[13.5px] text-[#999]">{row.reason}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/**
 * Mi perfil: a la izquierda quién eres y tus datos; a la derecha dos pestañas con nombres
 * claros, "Mi trabajo" (deberes, marcas y equipo) y "Vacaciones y permisos".
 */
export default function PerfilPagina({ perfil, cuenta }) {
  const [tab, setTab] = useState('trabajo')
  const [year, setYear] = useState(perfil.year)
  const years = useMemo(
    () => availableYears(perfil.vacations, perfil.permissions, perfil.year),
    [perfil.vacations, perfil.permissions, perfil.year],
  )
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)] gap-8 lg:gap-14 items-start">
      <Resumen perfil={perfil} cuenta={cuenta} />

      <div className="bg-white border border-[#e0ddd4] rounded-2xl min-w-0">
        <div
          role="tablist"
          aria-label="Secciones de Mi perfil"
          className="flex gap-6 px-6 border-b border-[#ece9df]"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`py-4 -mb-px text-[15px] font-semibold border-b-[3px] transition-colors ${
                tab === t.id
                  ? 'border-[#FFB800] text-[#111]'
                  : 'border-transparent text-[#999] hover:text-[#111]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`panel-${tab}`}
          aria-labelledby={`tab-${tab}`}
          className="p-6 sm:p-8 space-y-9"
        >
          {tab === 'trabajo' ? (
            <>
              <Deberes profile={perfil.profile} />
              <Marcas perfil={perfil} />
              <Equipo perfil={perfil} />
            </>
          ) : (
            <>
              <SelectorAnio
                years={years}
                year={year}
                currentYear={perfil.year}
                onChange={setYear}
              />
              <Vacaciones perfil={perfil} year={year} onChangeYear={setYear} />
              <Permisos perfil={perfil} year={year} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

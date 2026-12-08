import { STALE_MEETING_DAYS } from '../../utils/reunionesMeta'

/**
 * Modal "Crítico": marcas con más de STALE_MEETING_DAYS días sin reunión realizada, como
 * avatares (mismo lenguaje que "Por hacer" de Tácticas). Clic en un avatar → agendar una
 * reunión con esa marca ya seleccionada. Los datos llegan ya calculados del padre, que los
 * deriva del estado realtime de `meetings`, así que la lista se actualiza sola.
 *
 * @param {object}   props
 * @param {Array}    props.rows       — salida de staleMeetingClients()
 * @param {Function} props.onSchedule — (client) => void
 * @param {Function} props.onClose
 */
export default function StaleClientsModal({ rows, onSchedule, onClose }) {
  const anyUpcoming = rows.some((r) => r.hasUpcoming)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/30">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="stale-clients-title"
        className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col"
      >
        <div className="flex-shrink-0 px-6 pt-6 pb-4 border-b border-[#ece9df] flex items-start justify-between gap-4">
          <div>
            <p className="text-[12px] font-mono font-bold tracking-[0.14em] uppercase text-[#c62828]">
              Crítico
            </p>
            <h2 id="stale-clients-title" className="text-[18px] font-bold text-[#111]">
              {rows.length} {rows.length === 1 ? 'marca' : 'marcas'} con +{STALE_MEETING_DAYS} días
              sin reunión
            </h2>
            <p className="text-[13px] text-[#888] mt-0.5">
              Toca una marca para agendarle una reunión.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="text-[#999] hover:text-[#111] p-1"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor">
              <path d="M3 3l10 10M13 3L3 13" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          {rows.length === 0 ? (
            <p className="text-[15px] text-[#888]">
              Todas las marcas se reunieron en los últimos {STALE_MEETING_DAYS} días.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-x-2.5 gap-y-3">
              {rows.map(({ client, days, hasUpcoming }) => {
                const daysLabel = days === null ? 'Nunca' : `${days}d`
                const daysText =
                  days === null ? 'sin reuniones realizadas' : `${days} días sin reunión`
                return (
                  <li key={client.id} className="flex flex-col items-center gap-1 w-12">
                    <button
                      type="button"
                      onClick={() => onSchedule(client)}
                      title={`${client.name} · ${daysText}${hasUpcoming ? ' · ya agendada' : ''}`}
                      aria-label={`Agendar reunión con ${client.name} (${daysText}${hasUpcoming ? ', ya agendada' : ''})`}
                      className="relative block rounded-full ring-2 ring-white hover:ring-[#FFB800] transition-shadow"
                    >
                      {client.logo_url ? (
                        <img
                          src={client.logo_url}
                          alt=""
                          className="w-11 h-11 rounded-full object-cover border border-[#e0ddd4]"
                        />
                      ) : (
                        <span className="w-11 h-11 rounded-full bg-[#f0ede3] border border-[#e0ddd4] flex items-center justify-center text-[15px] font-bold text-[#999] uppercase">
                          {client.name?.[0]}
                        </span>
                      )}
                      {hasUpcoming && (
                        <span
                          aria-hidden="true"
                          className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#1565c0] ring-2 ring-white"
                        />
                      )}
                    </button>
                    <span
                      className={`text-[11px] font-mono font-bold leading-none ${
                        days === null ? 'text-[#c62828]' : 'text-[#888]'
                      }`}
                    >
                      {daysLabel}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          {anyUpcoming && (
            <p className="flex items-center gap-1.5 text-[12.5px] text-[#888] mt-4">
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-[#1565c0]" />
              Ya tiene una reunión agendada
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

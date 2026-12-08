import { useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import AttendeePicker from './AttendeePicker'
import ClientPicker from '../common/ClientPicker'
import GuestEmailsPicker, { emailsOfClient } from './GuestEmailsPicker'
import { isValidEmail, parseEmailList, uniqueEmails } from '../../utils/emails'
import { createMeeting, updateMeeting } from './meetingsApi'

/**
 * Modal unificado crear/editar — SOLO campos del formulario. Convención del proyecto: el
 * padre decide cuándo montar este componente — `meeting === null` es "crear", un objeto es
 * "editar" (undefined = no se monta). Las acciones de estado (marcar realizada, reagendar,
 * cancelar, eliminar) viven en `MeetingDetail.jsx` (vista de solo lectura, abierta antes de
 * llegar aquí) — mismo patrón que AdsDetail.jsx (acciones) → AdsForm.jsx (solo campos).
 */
export default function MeetingModal({
  meeting,
  defaultDate,
  defaultClientIds = [],
  clients,
  employees,
  onClose,
  onSaved,
}) {
  const { userProfile } = useAuth()
  const isEdit = meeting != null

  const [title, setTitle] = useState(meeting?.title ?? '')
  // Tolera reuniones viejas (solo client_id escalar, sin client_ids) para que al editarlas
  // el picker las muestre preseleccionadas. Al crear, `defaultClientIds` permite llegar con
  // marcas ya elegidas (p. ej. desde el modal "Crítico").
  const [clientIds, setClientIds] = useState(
    meeting?.client_ids?.length
      ? meeting.client_ids
      : meeting?.client_id
        ? [meeting.client_id]
        : isEdit
          ? []
          : defaultClientIds,
  )
  const [startsAt, setStartsAt] = useState(() =>
    toLocalInputValue(meeting?.starts_at ?? defaultDate),
  )
  const [modality, setModality] = useState(meeting?.modality ?? 'presencial')
  const [location, setLocation] = useState(meeting?.location ?? '')
  const [meetingUrl, setMeetingUrl] = useState(meeting?.meeting_url ?? '')
  const [notes, setNotes] = useState(meeting?.notes ?? '')
  const [attendeeIds, setAttendeeIds] = useState(meeting?.attendee_ids ?? [])
  const [gcalEmails, setGcalEmails] = useState(meeting?.gcal_emails ?? [])
  const [emailDraft, setEmailDraft] = useState('')
  // Datos a guardar mientras se pregunta por los correos nuevos (null = sin diálogo).
  const [pending, setPending] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  const canSubmit = title.trim() && startsAt

  // Reuniones anteriores a las invitaciones (gcal_sync=false) nunca se envían a Google Calendar.
  const syncs = meeting?.gcal_sync !== false
  const selectedClients = clientIds.map((id) => clients.find((c) => c.id === id)).filter(Boolean)
  const alreadyInvited = Boolean(meeting?.gcal_emails?.length || meeting?.attendee_ids?.length)
  const dateChanged = isEdit && startsAt !== toLocalInputValue(meeting.starts_at)

  /** Al quitar un cliente se quitan los correos de sus personas. */
  function handleClientsChange(ids) {
    const emailsFor = (list) =>
      list.flatMap((id) => {
        const client = clients.find((c) => c.id === id)
        return client ? emailsOfClient(client) : []
      })
    const kept = new Set(emailsFor(ids))
    const removed = new Set(emailsFor(clientIds.filter((id) => !ids.includes(id))))
    setGcalEmails((prev) => prev.filter((e) => !removed.has(e) || kept.has(e)))
    setClientIds(ids)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!canSubmit || submitting) return
    setError(null)

    const typed = parseEmailList(emailDraft)
    const invalid = typed.find((e) => !isValidEmail(e))
    if (invalid) {
      setError(`El correo «${invalid}» no es válido.`)
      return
    }
    const emails = uniqueEmails([...gcalEmails, ...typed])

    const newStartsAt = new Date(startsAt).toISOString()
    const fields = {
      title: title.trim(),
      client_ids: clientIds,
      starts_at: newStartsAt,
      modality,
      location,
      meeting_url: meetingUrl,
      notes,
      attendee_ids: attendeeIds,
    }
    if (syncs) fields.gcal_emails = emails

    // Reagendar una reunión ya marcada "realizada" la vuelve a dejar pendiente —
    // el marcado manual describe si ESA fecha se cumplió, no la reunión en abstracto.
    // Comparamos por instante (no por string) para no confundir formatos de timestamptz.
    if (
      isEdit &&
      meeting.status === 'realizada' &&
      new Date(newStartsAt).getTime() !== new Date(meeting.starts_at).getTime()
    ) {
      fields.status = 'programada'
    }

    const previous = new Set(meeting?.gcal_emails ?? [])
    const added = syncs ? emails.filter((email) => !previous.has(email)) : []
    if (added.length > 0) {
      setPending({ fields, added })
      return
    }
    await save(fields)
  }

  function confirmInvites(send) {
    const { fields, added } = pending
    setPending(null)
    save(
      send
        ? fields
        : { ...fields, gcal_emails: fields.gcal_emails.filter((e) => !added.includes(e)) },
    )
  }

  async function save(fields) {
    setSubmitting(true)
    const { data, error: err } = isEdit
      ? await updateMeeting(meeting.id, fields)
      : await createMeeting(userProfile?.company_id, fields, userProfile?.user_id)

    setSubmitting(false)
    if (err) {
      setError(isEdit ? 'Error al actualizar la reunión.' : 'Error al crear la reunión.')
      return
    }
    onSaved(data)
    onClose()
  }

  const labelClass =
    'block text-[13px] font-mono font-bold tracking-widest uppercase text-[#888] mb-1.5'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/30">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col"
      >
        <div className="flex-shrink-0 px-6 pt-6 pb-5 border-b border-[#ece9df] flex items-center justify-between">
          <h2 className="text-[19px] font-bold text-[#111]">
            {isEdit ? 'Editar reunión' : 'Nueva reunión'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[#999] hover:text-[#111] transition-colors p-1"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M2 2l12 12M14 2L2 14" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="px-6 py-5 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-[14px] rounded-xl px-4 py-3">
              {error}
            </div>
          )}

          <div>
            <label className={labelClass}>Título</label>
            <input
              type="text"
              autoFocus
              className="input-base w-full"
              placeholder="Asunto de la reunión"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <label className={labelClass}>
              Clientes{' '}
              <span className="normal-case font-normal text-[#bbb]">
                (opcional, si aplica más de una marca)
              </span>
            </label>
            <ClientPicker
              clients={clients}
              selectedIds={clientIds}
              onChange={handleClientsChange}
            />
          </div>

          <div>
            <label className={labelClass}>Fecha y hora</label>
            <input
              type="datetime-local"
              className="input-base w-full"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
            {syncs && alreadyInvited && dateChanged && (
              <p className="text-[13px] text-[#92400e] mt-1.5">
                Se notificará el cambio a los invitados.
              </p>
            )}
          </div>

          <div>
            <label className={labelClass}>Modalidad</label>
            <div className="flex gap-1 bg-[#f5f3eb] border border-[#e0ddd4] rounded-xl p-1 w-fit mb-2.5">
              {[
                { key: 'presencial', label: 'Presencial' },
                { key: 'videollamada', label: 'Videollamada' },
              ].map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setModality(m.key)}
                  className={`px-3.5 py-1.5 rounded-lg text-[14px] font-semibold transition-colors ${
                    modality === m.key
                      ? 'bg-white text-[#111] shadow-sm'
                      : 'text-[#777] hover:text-[#111]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {modality === 'presencial' ? (
              <input
                type="text"
                className="input-base w-full"
                placeholder="¿Dónde va a ser? (opcional)"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            ) : (
              <input
                type="url"
                className="input-base w-full"
                placeholder="Link de la reunión (opcional)"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
              />
            )}
          </div>

          <div>
            <label className={labelClass}>Participantes</label>
            <AttendeePicker
              employees={employees}
              selectedIds={attendeeIds}
              onChange={setAttendeeIds}
            />
            {syncs && attendeeIds.length > 0 && (
              <p className="text-[13px] text-[#888] mt-1.5">
                Recibirán la invitación de Google Calendar en su correo de MAPPI.
              </p>
            )}
          </div>

          <div>
            <p className={labelClass}>Invitados del cliente</p>
            {syncs ? (
              <GuestEmailsPicker
                clients={selectedClients}
                value={gcalEmails}
                onChange={setGcalEmails}
                draft={emailDraft}
                onDraftChange={setEmailDraft}
              />
            ) : (
              <p className="text-[13px] text-[#999]">
                Esta reunión se creó antes de las invitaciones por Google Calendar y no se envía.
              </p>
            )}
          </div>

          <div>
            <label className={labelClass}>Notas (opcional)</label>
            <textarea
              className="input-base w-full resize-none"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="flex-shrink-0 px-6 py-4 border-t border-[#ece9df] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-[14px] font-semibold text-[#666] hover:bg-[#f5f3eb] px-4 py-2.5 rounded-xl transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!canSubmit || submitting}
            className="bg-[#111] text-white text-[15px] font-bold px-5 py-2.5 rounded-xl hover:bg-[#222] transition-colors disabled:opacity-50 flex-shrink-0"
          >
            {isEdit ? 'Guardar cambios' : 'Crear reunión'}
          </button>
        </div>
      </form>

      {pending && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40">
          <button
            type="button"
            aria-label="Cerrar confirmación"
            tabIndex={-1}
            onClick={() => setPending(null)}
            className="absolute inset-0 cursor-default"
          />
          <div
            role="dialog"
            aria-label="Enviar invitación"
            className="relative bg-white rounded-2xl shadow-xl w-full max-w-sm max-h-[80vh] flex flex-col p-6"
          >
            <h3 className="text-[17px] font-bold text-[#111] mb-2">¿Enviar invitación?</h3>
            <p className="text-[14px] text-[#555] mb-2">
              Se enviará la invitación por Google Calendar a:
            </p>
            <ul className="text-[14px] font-medium text-[#111] mb-5 space-y-0.5 break-all overflow-y-auto min-h-0">
              {pending.added.map((email) => (
                <li key={email}>{email}</li>
              ))}
            </ul>
            {attendeeIds.length > 0 && (
              <p className="text-[13px] text-[#888] mb-4">
                El equipo MDN seleccionado la recibe en cualquier caso.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPending(null)}
                className="mr-auto text-[14px] font-semibold text-[#888] hover:text-[#111] py-2.5"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={() => confirmInvites(false)}
                className="text-[14px] font-semibold text-[#555] border border-[#e0ddd4] px-4 py-2.5 rounded-xl hover:bg-[#f5f3eb]"
              >
                No enviar
              </button>
              <button
                type="button"
                onClick={() => confirmInvites(true)}
                className="text-[14px] font-bold text-[#111] bg-[#FFB800] px-4 py-2.5 rounded-xl hover:bg-[#e6a600]"
              >
                Sí, enviar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Convierte un ISO string / Date a formato local "YYYY-MM-DDTHH:mm" para el input. */
function toLocalInputValue(value) {
  const d = value instanceof Date ? value : value ? new Date(value) : new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

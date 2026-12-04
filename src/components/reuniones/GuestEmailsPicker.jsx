import { isValidEmail, normalizeEmail, parseEmailList, uniqueEmails } from '../../utils/emails'

/**
 * Invitados externos de una reunión: personas de los clientes elegidos (las de la ficha,
 * `metric_clients.contacts`) y correos escritos a mano. `value` es la lista plana de correos
 * (lo que se guarda en `meetings.gcal_emails`); una persona está marcada si su correo está
 * en la lista, y lo que no pertenece a ninguna persona visible se muestra como chip manual.
 * El texto a medio escribir (`draft`) vive en el padre para no perderlo al guardar.
 */
export default function GuestEmailsPicker({ clients, value, onChange, draft, onDraftChange }) {
  const selected = new Set(value)
  const contactEmails = new Set(clients.flatMap(emailsOfClient))
  const manual = value.filter((email) => !contactEmails.has(email))

  function toggle(email) {
    onChange(selected.has(email) ? value.filter((e) => e !== email) : [...value, email])
  }

  function addDraft() {
    const emails = parseEmailList(draft)
    if (emails.length === 0 || !emails.every(isValidEmail)) return
    onChange(uniqueEmails([...value, ...emails]))
    onDraftChange('')
  }

  const draftInvalid = parseEmailList(draft).some((e) => !isValidEmail(e))

  return (
    <div className="space-y-3">
      {clients.map((client) => {
        const contacts = (client.contacts ?? []).filter((c) => c.name?.trim())
        return (
          <div key={client.id}>
            {contacts.length > 0 && (
              <p className="text-[13px] font-semibold text-[#333] mb-1">{client.name}</p>
            )}
            {emailsOfClient(client).length === 0 && (
              <p className="text-[13px] text-[#92400e] bg-[#fef3c7] rounded-lg px-3 py-2 mb-1">
                {client.name} no tiene correos cargados; no recibirá invitación de Google Calendar.
              </p>
            )}
            {contacts.map((contact, i) => {
              const email = normalizeEmail(contact.email)
              return (
                <label
                  key={i}
                  className={`flex items-start gap-2 py-1 text-[13.5px] ${
                    email ? 'cursor-pointer text-[#333]' : 'text-[#aaa]'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-1 accent-[#FFB800]"
                    disabled={!email}
                    checked={Boolean(email) && selected.has(email)}
                    onChange={() => toggle(email)}
                  />
                  <span className="min-w-0">
                    <span className="font-medium">{contact.name}</span>
                    {contact.role && <span className="text-[#888]"> · {contact.role}</span>}
                    <span className="block text-[12.5px] text-[#888] break-all">
                      {email || 'Sin correo; no recibirá invitación'}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        )
      })}

      <div>
        <label htmlFor="guest-email" className="block text-[13px] text-[#666] mb-1">
          Invitar por correo (personas sin ficha)
        </label>
        <div className="flex gap-2">
          <input
            id="guest-email"
            type="text"
            inputMode="email"
            className="input-base flex-1 min-w-0"
            placeholder="encargado@cliente.com"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              addDraft()
            }}
          />
          <button
            type="button"
            onClick={addDraft}
            disabled={!draft.trim() || draftInvalid}
            className="text-[13px] font-semibold text-[#555] border border-[#e0ddd4] px-3 rounded-xl hover:bg-[#f5f3eb] disabled:opacity-40"
          >
            Agregar
          </button>
        </div>
        {manual.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {manual.map((email) => (
              <span
                key={email}
                className="flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-[#faf9f5] border border-[#ece9df] text-[13px] text-[#333] break-all"
              >
                {email}
                <button
                  type="button"
                  onClick={() => toggle(email)}
                  aria-label={`Quitar ${email}`}
                  className="text-[#aaa] hover:text-red-500 px-1"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function emailsOfClient(client) {
  return (client.contacts ?? [])
    .filter((c) => c.name?.trim())
    .map((c) => normalizeEmail(c.email))
    .filter(Boolean)
}

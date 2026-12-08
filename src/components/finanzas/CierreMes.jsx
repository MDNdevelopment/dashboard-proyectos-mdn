import { useState } from 'react'

const BOTON =
  'px-3 py-1.5 rounded-lg text-[12.5px] font-semibold border border-[#e0ddd4] bg-white text-[#555] hover:bg-[#f5f3eb] disabled:opacity-50'

/**
 * Cierre manual del mes del libro. Cerrado = solo lectura para todos hasta que
 * alguien con `finanzas.libro.cerrar_mes` lo reabra (el bloqueo real está en la BD).
 */
export default function CierreMes({ cerrado, nombreMes, puedeCerrar, ocupado, onCambiar }) {
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)

  async function cambiar(valor) {
    setEnviando(true)
    await onCambiar(valor)
    setEnviando(false)
    setConfirmando(false)
  }

  if (cerrado) {
    return (
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#111] px-3 py-1 font-mono text-[12px] font-semibold text-white">
          Mes cerrado
        </span>
        {puedeCerrar && (
          <button
            type="button"
            disabled={enviando}
            onClick={() => cambiar(false)}
            className={BOTON}
          >
            {enviando ? 'Reabriendo…' : 'Reabrir mes'}
          </button>
        )}
      </div>
    )
  }

  if (!puedeCerrar) return null

  if (!confirmando) {
    return (
      <button
        type="button"
        disabled={ocupado}
        title={ocupado ? 'Espera a que se guarden los cambios' : undefined}
        onClick={() => setConfirmando(true)}
        className={BOTON}
      >
        Cerrar mes
      </button>
    )
  }

  return (
    <div
      role="group"
      aria-label="Confirmar cierre"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-[#e0ddd4] bg-white px-3 py-2"
    >
      <span className="text-[13px] text-[#555]">
        ¿Cerrar {nombreMes}? Nadie podrá editarlo hasta que se reabra.
      </span>
      <button
        type="button"
        disabled={enviando || ocupado}
        onClick={() => cambiar(true)}
        className="px-3 py-1.5 rounded-lg bg-[#FFB800] text-[12.5px] font-bold text-[#111] disabled:opacity-50"
      >
        {enviando ? 'Cerrando…' : 'Sí, cerrar'}
      </button>
      <button
        type="button"
        disabled={enviando}
        onClick={() => setConfirmando(false)}
        className={BOTON}
      >
        Cancelar
      </button>
    </div>
  )
}

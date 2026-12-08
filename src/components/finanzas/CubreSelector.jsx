import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatoUsd } from '../../utils/finanzasLibro'

/** Elige qué marcas de la cartera cubre un cobro (de ahí salen el % y el pendiente). */
export default function CubreSelector({ ids, cartera, onChange, disabled, label }) {
  const [pos, setPos] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const botonRef = useRef(null)
  const panelRef = useRef(null)

  const elegidas = cartera.filter((c) => ids.includes(c.id))
  const texto =
    elegidas.length === 0
      ? '—'
      : elegidas.length === 1
        ? elegidas[0].descripcion || 'Sin nombre'
        : `${elegidas.length} marcas`

  useEffect(() => {
    if (!pos) return
    const fuera = (e) => {
      if (!panelRef.current?.contains(e.target) && !botonRef.current?.contains(e.target))
        setPos(null)
    }
    const esc = (e) => e.key === 'Escape' && setPos(null)
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', fuera)
      document.removeEventListener('keydown', esc)
    }
  }, [pos])

  function abrir() {
    const r = botonRef.current.getBoundingClientRect()
    const top = Math.min(r.bottom + 4, window.innerHeight - 320)
    setBusqueda('')
    setPos({ top, left: Math.min(r.left, window.innerWidth - 300) })
  }

  const q = busqueda.trim().toLowerCase()
  const visibles = cartera.filter((c) => c.descripcion.toLowerCase().includes(q))

  return (
    <>
      <button
        ref={botonRef}
        type="button"
        onClick={() => (pos ? setPos(null) : abrir())}
        disabled={disabled}
        aria-label={label}
        title={elegidas.map((c) => c.descripcion).join(', ')}
        className="w-full text-left truncate px-2 py-1.5 text-[13px] text-[#555] hover:bg-[#fff6da] disabled:hover:bg-transparent"
      >
        {texto}
      </button>
      {pos &&
        createPortal(
          <div
            ref={panelRef}
            style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 9999 }}
            className="w-72 bg-white border border-[#e8e5db] rounded-xl shadow-lg p-2"
          >
            <input
              autoFocus
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar marca…"
              className="input-base input-compact mb-2"
            />
            <div className="max-h-60 overflow-y-auto">
              {visibles.length === 0 && (
                <p className="text-[12.5px] text-[#999] px-2 py-3">
                  {cartera.length ? 'Sin coincidencias' : 'Llena primero la cartera del mes'}
                </p>
              )}
              {visibles.map((c) => (
                <label
                  key={c.id}
                  className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[#f5f3eb] text-[13px] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={ids.includes(c.id)}
                    onChange={(e) =>
                      onChange(e.target.checked ? [...ids, c.id] : ids.filter((x) => x !== c.id))
                    }
                    className="accent-[#FFB800]"
                  />
                  <span className="flex-1 truncate">{c.descripcion || 'Sin nombre'}</span>
                  <span className="font-mono text-[12px] text-[#888]">
                    {formatoUsd(c.montoUsd)}
                  </span>
                </label>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}

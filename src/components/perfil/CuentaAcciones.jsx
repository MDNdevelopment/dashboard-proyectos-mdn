import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../supabase'
import AvatarUpload from '../empresa/AvatarUpload'
import CambiarClaveForm from './CambiarClaveForm'

/**
 * Botones "Cambiar foto" y "Cambiar contraseña" de Mi perfil. La foto reutiliza el
 * AvatarUpload del Sidebar (trigger oculto + recorte); la clave abre un diálogo. En
 * "Ver como" (`canEdit` false) no se renderiza nada: actuaría sobre la cuenta real.
 */
export default function CuentaAcciones({
  profile,
  email,
  canEdit,
  onAvatarChanged,
  className = '',
  stacked = false,
}) {
  const inputRef = useRef(null)
  const [claveOpen, setClaveOpen] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!claveOpen) return undefined
    const onKey = (e) => e.key === 'Escape' && setClaveOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [claveOpen])

  if (!canEdit) return null

  async function handleUploaded(url) {
    setError(null)
    const { error: updateError } = await supabase
      .from('users')
      .update({ avatar_url: url })
      .eq('user_id', profile.user_id)
    if (updateError) {
      setError('No se pudo guardar la foto. Intenta de nuevo.')
      return
    }
    await onAvatarChanged?.()
  }

  const base = 'px-4 py-2 rounded-lg text-[14px] font-semibold border transition-colors text-center'
  return (
    <div className={className}>
      <div className={stacked ? 'grid gap-2' : 'flex flex-wrap gap-2'}>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={`${base} bg-[#FFB800] border-[#FFB800] text-[#111] hover:bg-[#f0ac00]`}
        >
          Cambiar foto
        </button>
        <button
          type="button"
          onClick={() => setClaveOpen(true)}
          className={`${base} bg-white border-[#e0ddd4] text-[#333] hover:bg-[#f5f3eb]`}
        >
          Cambiar contraseña
        </button>
      </div>
      {error && <p className="text-[12.5px] text-red-600 mt-2">{error}</p>}
      <AvatarUpload
        user={profile}
        onUploaded={handleUploaded}
        size={0}
        label=""
        triggerRef={inputRef}
      />
      {claveOpen &&
        createPortal(
          <div
            role="presentation"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/25 backdrop-blur-[3px]"
            onMouseDown={(e) => e.target === e.currentTarget && setClaveOpen(false)}
          >
            <div
              role="dialog"
              aria-label="Cambiar contraseña"
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-[18px] font-bold text-[#111]">Cambiar contraseña</h2>
                <button
                  type="button"
                  onClick={() => setClaveOpen(false)}
                  aria-label="Cerrar"
                  className="w-7 h-7 rounded-lg text-[#999] hover:text-[#111] hover:bg-[#f0ede3]"
                >
                  ✕
                </button>
              </div>
              <CambiarClaveForm email={email} />
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

import { useState } from 'react'
import { supabase } from '../../supabase'
import { MIN_PASSWORD_LENGTH } from '../../lib/passwordRules'
import { validatePasswordChange } from '../../utils/miPerfil'

/**
 * Cambio de contraseña. Verifica la clave actual con signInWithPassword antes de llamar a
 * updateUser: sin eso, una sesión abierta en un equipo ajeno bastaría para tomar la cuenta.
 */
export default function CambiarClaveForm({ email }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setDone(false)
    const validation = validatePasswordChange({ current, next, confirm }, MIN_PASSWORD_LENGTH)
    if (validation) {
      setError(validation)
      return
    }
    setError('')
    setSaving(true)
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password: current,
    })
    if (signInError) {
      setError('La contraseña actual es incorrecta.')
      setSaving(false)
      return
    }
    const { error: updateError } = await supabase.auth.updateUser({ password: next })
    setSaving(false)
    if (updateError) {
      setError('No se pudo cambiar la contraseña. Intenta de nuevo.')
      return
    }
    setCurrent('')
    setNext('')
    setConfirm('')
    setDone(true)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <input
        type="password"
        className="input-base"
        placeholder="Contraseña actual"
        autoComplete="current-password"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <input
        type="password"
        className="input-base"
        placeholder={`Contraseña nueva (mín. ${MIN_PASSWORD_LENGTH} caracteres)`}
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      <input
        type="password"
        className="input-base"
        placeholder="Repite la contraseña nueva"
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      {error && <p className="text-[13px] text-red-600">{error}</p>}
      {done && <p className="text-[13px] text-green-700">Contraseña actualizada.</p>}
      <button
        type="submit"
        disabled={saving}
        className="px-4 py-2 rounded-lg bg-[#FFB800] text-[#111] text-[14px] font-semibold disabled:opacity-50"
      >
        {saving ? 'Guardando…' : 'Guardar contraseña'}
      </button>
    </form>
  )
}

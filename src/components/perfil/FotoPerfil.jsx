/** Foto de perfil (o iniciales sobre el color dado). Redonda, tamaño en px. */
export default function FotoPerfil({ profile, size = 72, color = '#888' }) {
  const initials = `${profile.first_name?.[0] ?? ''}${profile.last_name?.[0] ?? ''}`.toUpperCase()
  if (profile.avatar_url) {
    return (
      <img
        src={profile.avatar_url}
        alt={initials}
        style={{ width: size, height: size }}
        className="rounded-full object-cover flex-shrink-0"
      />
    )
  }
  return (
    <span
      style={{ width: size, height: size, fontSize: size * 0.36, background: color }}
      className="rounded-full flex items-center justify-center font-mono font-bold text-white flex-shrink-0"
    >
      {initials}
    </span>
  )
}

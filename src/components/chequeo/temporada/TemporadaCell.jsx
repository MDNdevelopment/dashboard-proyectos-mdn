import StatusPill from '../../common/StatusPill'
import {
  FORMATO_META,
  FORMATOS,
  NO_STATUS,
  STATUSES_BY_FIELD,
  STATUS_META,
} from '../../../utils/temporada'

/**
 * Un campo de la celda cliente × slot: una píldora editable (si hay permiso) con el formato o
 * el estado de esa columna. `field` es `formato`, `diseno_status` o `audiovisual_status`; la
 * columna en blanco se muestra como «Sin estado» / «Sin formato», y esa opción va primera en
 * el menú para poder volver a dejarla en blanco (se guarda como null).
 */
export default function TemporadaCell({ field, row, canManage, onChange }) {
  const isFormato = field === 'formato'
  return (
    <StatusPill
      size="sm"
      value={row?.[field] ?? NO_STATUS}
      meta={isFormato ? FORMATO_META : STATUS_META}
      options={[NO_STATUS, ...(isFormato ? FORMATOS : STATUSES_BY_FIELD[field])]}
      editable={canManage}
      onChange={(next) => onChange(field, next || null)}
    />
  )
}

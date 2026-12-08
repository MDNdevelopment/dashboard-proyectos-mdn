import { useEffect, useRef, useState } from 'react'
import LibroTabla from './LibroTabla'
import { filasDeRol, filasDeTabla, formatoUsd, resumenMes } from '../../utils/finanzasLibro'

const BOTON =
  'px-3 py-1.5 rounded-lg text-[12.5px] font-semibold text-[#555] border border-[#e0ddd4] bg-white hover:bg-[#f5f3eb] disabled:opacity-50'

/** Bloques de cada pestaña, de izquierda a derecha, tal como están en la hoja. */
const DISPOSICION = {
  relacion: ['cartera', 'cobro_bs', 'cobro_divisa', 'campana', 'porcentajes', 'cuenta_ganancia'],
  distribucion: ['ganancia', 'socios', 'gasto', 'cuenta_ganancia'],
  cuentas: ['ganancia', 'socios', 'cuenta_ganancia'],
}

function Panel({ titulo, children }) {
  // `w-0 min-w-full`: ocupa el ancho de su columna sin ensancharla.
  return (
    <section
      className="w-0 min-w-full bg-white border border-[#e0ddd4] rounded-2xl p-3"
      aria-label={titulo}
    >
      <h2 className="text-[15px] font-bold text-[#111] mb-3">{titulo}</h2>
      {children}
    </section>
  )
}

function PartidasPct({ pcts, canEdit, onGuardar }) {
  const [borrador, setBorrador] = useState(pcts)
  useEffect(() => setBorrador(pcts), [pcts])
  const suma = Object.values(borrador).reduce((t, v) => t + Number(v || 0), 0)
  const cambiado = JSON.stringify(borrador) !== JSON.stringify(pcts)
  return (
    <Panel titulo="Distribución de %">
      <div className="flex flex-wrap items-end gap-3">
        {[
          ['gastos', 'Gastos'],
          ['socios', 'Socios'],
          ['ganancia', 'Ganancia'],
        ].map(([k, label]) => (
          <label key={k} className="text-[12px] font-mono text-[#888]">
            {label}
            <input
              type="number"
              value={borrador[k]}
              readOnly={!canEdit}
              onChange={(e) => setBorrador({ ...borrador, [k]: e.target.value })}
              className="input-base input-compact w-20 block font-mono"
            />
          </label>
        ))}
        {canEdit && cambiado && (
          <button
            type="button"
            disabled={suma !== 100}
            onClick={() =>
              onGuardar({
                gastos: Number(borrador.gastos),
                socios: Number(borrador.socios),
                ganancia: Number(borrador.ganancia),
              })
            }
            className={BOTON}
          >
            Guardar %
          </button>
        )}
      </div>
      {suma !== 100 && <p className="text-[12.5px] text-red-600 mt-2">Deben sumar 100%.</p>}
    </Panel>
  )
}

function NuevaTabla({ onCrear }) {
  const [titulo, setTitulo] = useState('')
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!titulo.trim()) return
        onCrear(titulo.trim())
        setTitulo('')
      }}
    >
      <input
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        placeholder="Nombre de una tabla nueva (p. ej. Compra de divisas)"
        className="input-base max-w-md"
      />
      <button type="submit" className={BOTON}>
        + Tabla
      </button>
    </form>
  )
}

/**
 * Una pestaña de la hoja: sus tablas en una sola fila. Ganancia, Socios y el bloque
 * de Ganancia se repiten en varias pestañas de la hoja; aquí son las MISMAS tablas
 * (un dato, un solo sitio).
 */
export default function LibroView({
  vista,
  year,
  tablas,
  filas,
  pcts,
  canEdit,
  onCambiar,
  onBorrar,
  onGuardarPcts,
  onCrearTabla,
  onRenombrarTabla,
  onBorrarTabla,
}) {
  const filaRef = useRef(null)

  const cartera = filasDeRol(tablas, filas, 'cartera').sort((a, b) => a.orden - b.orden)
  const r = resumenMes(tablas, filas, pcts)

  // En Ganancia socio las dos tablas llevan el encabezado que usa la hoja.
  const encabezados =
    vista === 'cuentas'
      ? {
          ganancia: `Ganancia (${pcts.ganancia}%) · Bancaribe César`,
          socios: `Pago socios (${pcts.socios}%) · Banco Plaza`,
        }
      : {}
  // En Distribución la hoja muestra solo cliente, $ y saldo.
  const columnasDeVista =
    vista === 'distribucion'
      ? {
          ganancia: ['descripcion', 'usd', 'saldo'],
          socios: ['descripcion', 'usd', 'saldo'],
        }
      : {}

  const tabla = (t) => (
    <LibroTabla
      key={t.id}
      tablaId={t.id}
      titulo={encabezados[t.rol] ?? t.titulo}
      rol={t.rol}
      columnas={columnasDeVista[t.rol]}
      filas={filasDeTabla(filas, t.id)}
      cartera={cartera}
      anio={year}
      canEdit={canEdit}
      onCambiar={onCambiar}
      onBorrar={onBorrar}
      onRenombrar={t.rol === 'libre' ? (titulo) => onRenombrarTabla(t.id, titulo) : undefined}
      onBorrarTabla={t.rol === 'libre' ? () => onBorrarTabla(t.id) : undefined}
      resumen={
        t.rol === 'gasto' && (
          <span className="font-mono text-[12px] text-[#888]">
            Presupuesto <b className="text-[#111]">{formatoUsd(r.presupuestoGastos)}</b>
          </span>
        )
      }
    />
  )

  // Un bloque por columna y, a la derecha, las tablas propias.
  const disposicion = DISPOSICION[vista] ?? []
  const deTabla = (t) => ({
    id: t.id,
    nombre: encabezados[t.rol] ?? t.titulo,
    contenido: tabla(t),
  })
  const bloques = [
    ...disposicion.flatMap((b) =>
      b === 'porcentajes'
        ? [
            {
              id: b,
              nombre: 'Distribución de %',
              ancho: 'w-[340px]',
              contenido: <PartidasPct pcts={pcts} canEdit={canEdit} onGuardar={onGuardarPcts} />,
            },
          ]
        : tablas.filter((t) => t.rol === b).map(deTabla),
    ),
    ...tablas.filter((t) => t.vista === vista && !disposicion.includes(t.rol)).map(deTabla),
  ]

  /** Desplaza solo la fila de tablas hasta el bloque, sin mover la página. */
  function irA(id) {
    const fila = filaRef.current
    const destino = fila?.querySelector(`[data-bloque="${id}"]`)
    if (!destino) return
    fila.scrollTo({ left: destino.offsetLeft - fila.offsetLeft, behavior: 'smooth' })
  }

  return (
    <div className="space-y-3">
      <nav aria-label="Ir a una tabla" className="flex flex-wrap gap-1.5">
        {bloques.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => irA(b.id)}
            className="rounded-full border border-[#e0ddd4] bg-white px-3 py-1 text-[12.5px] font-semibold text-[#555] hover:border-[#FFB800] hover:bg-[#fff6da] hover:text-[#111]"
          >
            {b.nombre}
          </button>
        ))}
      </nav>

      <div ref={filaRef} className="flex items-start gap-3 overflow-x-auto pb-3">
        {bloques.map((b) => (
          <div key={b.id} data-bloque={b.id} className={`flex-none ${b.ancho ?? ''}`}>
            {b.contenido}
          </div>
        ))}
      </div>

      {canEdit && <NuevaTabla onCrear={(titulo) => onCrearTabla(vista, titulo)} />}
    </div>
  )
}

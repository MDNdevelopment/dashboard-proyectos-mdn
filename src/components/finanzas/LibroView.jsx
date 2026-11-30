import { useEffect, useRef, useState } from 'react'
import LibroTabla from './LibroTabla'
import { loadClients } from '../metricas/metricsApi'
import { loadMesAnterior } from './libroApi'
import { clientInMonth } from '../../utils/clientInMonth'
import {
  filaVacia,
  filasDeRol,
  filasDeTabla,
  formatoCelda,
  formatoUsd,
  nuevaFila,
  pendientesPorCobrar,
  resumenMes,
  sumar,
} from '../../utils/finanzasLibro'

const BOTON =
  'px-3 py-1.5 rounded-lg text-[12.5px] font-semibold text-[#555] border border-[#e0ddd4] bg-white hover:bg-[#f5f3eb] disabled:opacity-50'

const normal = (s) => s.trim().toLowerCase()

/** Bloques de cada pestaña, de izquierda a derecha, en el orden de la hoja. */
const DISPOSICION = {
  relacion: [
    'cartera',
    'cobro_bs',
    'cobro_divisa',
    'campana',
    'porcentajes',
    'ingreso_extra',
    'pendiente',
    'movimiento',
  ],
  distribucion: ['ganancia', 'socios', 'gasto', 'referencia'],
  cuentas: ['ganancia', 'socios', 'cuenta_ganancia', 'cuenta_socios'],
}

function Dato({ label, valor, alerta }) {
  return (
    <span className="font-mono text-[12px] text-[#888]">
      {label} <b className={alerta ? 'text-red-600' : 'text-[#111]'}>{valor}</b>
    </span>
  )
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

function Lista({ filas, vacio }) {
  if (!filas.length) return <p className="text-[13px] text-[#999]">{vacio}</p>
  return (
    <ul className="divide-y divide-[#f0ede3] max-h-72 overflow-y-auto">
      {filas.map((f) => (
        <li key={f.id} className="flex justify-between gap-3 py-1.5 text-[13px]">
          <span className="truncate text-[#333]">{f.nombre}</span>
          <span className="font-mono text-[#111] whitespace-nowrap">{f.valor}</span>
        </li>
      ))}
    </ul>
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

function MovimientoCartera({ clients, year, month }) {
  const prev = month === 1 ? [year - 1, 12] : [year, month - 1]
  const ahora = clients.filter((c) => clientInMonth(c, year, month))
  const antes = clients.filter((c) => clientInMonth(c, ...prev))
  const fuera = (a, b) => a.filter((c) => !b.some((x) => x.id === c.id))
  const filas = (lista) =>
    lista.map((c) => ({
      id: c.id,
      nombre: c.name,
      valor: c.monthly_fee ? formatoUsd(Number(c.monthly_fee)) : '',
    }))
  return (
    <Panel titulo="Movimiento de cartera">
      <p className="font-mono text-[11px] uppercase text-[#888] mb-1">Entraron</p>
      <Lista filas={filas(fuera(ahora, antes))} vacio="Ninguna este mes" />
      <p className="font-mono text-[11px] uppercase text-[#888] mt-3 mb-1">Se retiraron</p>
      <Lista filas={filas(fuera(antes, ahora))} vacio="Ninguna este mes" />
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
 * Una pestaña de la hoja: sus tablas y paneles calculados, en columnas una al lado
 * de otra. Ganancia y Socios son las MISMAS tablas en Distribución y en Ganancia
 * socio (un dato, un solo sitio).
 */
export default function LibroView({
  vista,
  companyId,
  year,
  month,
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
  onError,
}) {
  const [clients, setClients] = useState([])
  const [ocupado, setOcupado] = useState(false)
  const filaRef = useRef(null)

  useEffect(() => {
    if (vista !== 'relacion') return
    loadClients(companyId, null, { includeArchived: true }).then(({ data }) =>
      setClients(data ?? []),
    )
  }, [companyId, vista])

  const cartera = filasDeRol(tablas, filas, 'cartera').sort((a, b) => a.orden - b.orden)
  const r = resumenMes(tablas, filas, pcts)

  const siguiente = (tablaId) =>
    filasDeTabla(filas, tablaId).reduce((m, f) => Math.max(m, f.orden), 0) + 1

  async function conBloqueo(fn) {
    setOcupado(true)
    try {
      await fn()
    } finally {
      setOcupado(false)
    }
  }

  function traerDeEmpresa(tabla) {
    const actuales = filasDeTabla(filas, tabla.id)
    const ids = new Set(actuales.map((f) => f.clientId).filter(Boolean))
    const nombres = new Set(actuales.map((f) => normal(f.descripcion)))
    let orden = siguiente(tabla.id)
    const nuevas = clients
      .filter(
        (c) =>
          clientInMonth(c, year, month) &&
          !c.es_intercambio &&
          !ids.has(c.id) &&
          !nombres.has(normal(c.name)),
      )
      .map((c) => ({
        ...nuevaFila(tabla.id, orden++),
        descripcion: c.name,
        montoUsd: c.monthly_fee ? Number(c.monthly_fee) : null,
        clientId: c.id,
      }))
    if (nuevas.length) onCambiar(nuevas)
    else onError('No hay marcas nuevas que traer de Empresa → Clientes.')
  }

  async function delMesAnterior(rol) {
    const prev = await loadMesAnterior(companyId, year, month)
    if (prev.error) {
      onError('No se pudo leer el mes anterior.')
      return null
    }
    return filasDeRol(prev.tablas, prev.filas, rol).sort((a, b) => a.orden - b.orden)
  }

  const copiarCartera = (tabla) =>
    conBloqueo(async () => {
      const previas = await delMesAnterior('cartera')
      if (!previas) return
      if (!previas.length) return onError('El mes anterior no tiene cartera.')
      const nombres = new Set(filasDeTabla(filas, tabla.id).map((f) => normal(f.descripcion)))
      let orden = siguiente(tabla.id)
      onCambiar(
        previas
          .filter((f) => !nombres.has(normal(f.descripcion)))
          .map((f) => ({
            ...nuevaFila(tabla.id, orden++),
            descripcion: f.descripcion,
            montoUsd: f.montoUsd,
            clientId: f.clientId,
          })),
      )
    })

  const traerSaldo = (tabla) =>
    conBloqueo(async () => {
      const previas = await delMesAnterior(tabla.rol)
      if (!previas) return
      if (!previas.length) return onError('El mes anterior no tiene movimientos en esta cuenta.')
      const orden = filasDeTabla(filas, tabla.id).reduce((m, f) => Math.min(m, f.orden), 1) - 1
      onCambiar([
        { ...nuevaFila(tabla.id, orden), descripcion: 'SALDO ANTERIOR', montoUsd: sumar(previas) },
      ])
    })

  function acciones(t) {
    if (t.rol === 'cartera')
      return (
        <>
          <button type="button" className={BOTON} onClick={() => traerDeEmpresa(t)}>
            Traer de Empresa → Clientes
          </button>
          <button
            type="button"
            className={BOTON}
            disabled={ocupado}
            onClick={() => copiarCartera(t)}
          >
            Copiar del mes anterior
          </button>
        </>
      )
    const yaTieneSaldo = filasDeTabla(filas, t.id).some((f) => f.descripcion === 'SALDO ANTERIOR')
    if ((t.rol === 'cuenta_ganancia' || t.rol === 'cuenta_socios') && !yaTieneSaldo)
      return (
        <button type="button" className={BOTON} disabled={ocupado} onClick={() => traerSaldo(t)}>
          Traer saldo del mes anterior
        </button>
      )
    return null
  }

  function resumenTabla(t) {
    if (t.rol === 'gasto')
      return (
        <>
          <Dato label="Presupuesto" valor={formatoUsd(r.presupuestoGastos)} />
          <Dato
            label="Disponible"
            valor={formatoUsd(r.disponibleGastos)}
            alerta={r.disponibleGastos < 0}
          />
        </>
      )
    return null
  }

  // En Ganancia socio las dos tablas llevan el encabezado que usa la hoja.
  const encabezados =
    vista === 'cuentas'
      ? {
          ganancia: `Ganancia (${pcts.ganancia}%) · Bancaribe César`,
          socios: `Pago socios (${pcts.socios}%) · Banco Plaza`,
        }
      : {}

  const pendientes = pendientesPorCobrar(tablas, filas)
  const cobros = [
    ...filasDeRol(tablas, filas, 'cobro_bs'),
    ...filasDeRol(tablas, filas, 'cobro_divisa'),
  ].filter((f) => !filaVacia(f))

  const tabla = (t) => (
    <LibroTabla
      key={t.id}
      tablaId={t.id}
      titulo={encabezados[t.rol] ?? t.titulo}
      rol={t.rol}
      filas={filasDeTabla(filas, t.id)}
      cartera={cartera}
      anio={year}
      canEdit={canEdit}
      onCambiar={onCambiar}
      onBorrar={onBorrar}
      onRenombrar={t.rol === 'libre' ? (titulo) => onRenombrarTabla(t.id, titulo) : undefined}
      onBorrarTabla={t.rol === 'libre' ? () => onBorrarTabla(t.id) : undefined}
      acciones={acciones(t)}
      resumen={resumenTabla(t)}
    />
  )

  const paneles = {
    referencia: () => (
      <Panel key="referencia" titulo="Referencia de cobros del mes">
        <Lista
          vacio="Aún no hay cobros en Relación."
          filas={cobros.map((c) => {
            const enBs = c.montoBs !== null && c.montoUsd === null
            const base = enBs ? c.montoBs : c.montoUsd
            const parte = (p) =>
              enBs ? `Bs ${formatoCelda((base * p) / 100)}` : formatoUsd((base * p) / 100)
            return {
              id: c.id,
              nombre: c.descripcion,
              valor: `${parte(pcts.ganancia)} · ${parte(pcts.socios)}`,
            }
          })}
        />
      </Panel>
    ),
    pendiente: () => (
      <Panel key="pendiente" titulo={`Pendiente por cobrar · ${formatoUsd(r.pendiente)}`}>
        <Lista
          vacio="Toda la cartera está cubierta."
          filas={pendientes.map((f) => ({
            id: f.id,
            nombre: f.descripcion,
            valor: formatoUsd(f.montoUsd),
          }))}
        />
      </Panel>
    ),
    movimiento: () => (
      <MovimientoCartera key="movimiento" clients={clients} year={year} month={month} />
    ),
    porcentajes: () => (
      <PartidasPct key="porcentajes" pcts={pcts} canEdit={canEdit} onGuardar={onGuardarPcts} />
    ),
  }

  const nombresPanel = {
    referencia: 'Referencia de cobros',
    pendiente: 'Pendiente por cobrar',
    movimiento: 'Movimiento de cartera',
    porcentajes: 'Distribución de %',
  }

  // Un bloque por columna: las tablas de la disposición, los paneles y, a la
  // derecha, las tablas propias.
  const disposicion = DISPOSICION[vista] ?? []
  const deTabla = (t) => ({
    id: t.id,
    nombre: encabezados[t.rol] ?? t.titulo,
    contenido: tabla(t),
  })
  const bloques = [
    ...disposicion.flatMap((b) =>
      paneles[b]
        ? [{ id: b, nombre: nombresPanel[b], contenido: paneles[b](), ancho: 'w-[340px]' }]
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

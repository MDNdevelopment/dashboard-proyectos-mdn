import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import ConfirmDeleteDialog from '../common/ConfirmDeleteDialog'
import CubreSelector from './CubreSelector'
import {
  aplicarCelda,
  columnasDe,
  ENCABEZADOS_POR_ROL,
  filaVacia,
  formatoCelda,
  formatoUsd,
  nuevaFila,
  parsePegado,
  pctDeCartera,
  saldos,
  sumar,
} from '../../utils/finanzasLibro'

// Anchos fijos en px: las tablas van una al lado de otra, como en la hoja.
const COLUMNAS = {
  pagado: { titulo: '✓', ancho: 30, calculada: true },
  fecha: { titulo: 'Fecha', ancho: 56 },
  descripcion: { titulo: 'Descripción', ancho: 160 },
  bs: { titulo: 'Bs', ancho: 100, numero: true },
  tasa: { titulo: 'Tasa', ancho: 68, numero: true },
  usd: { titulo: '$', ancho: 86, numero: true },
  cubre: { titulo: 'Cubre', ancho: 88, calculada: true },
  pct: { titulo: '%', ancho: 54, numero: true, calculada: true },
  saldo: { titulo: 'Saldo', ancho: 96, numero: true, calculada: true },
  nota: { titulo: 'Nota', ancho: 84 },
}
const ANCHO_BORRAR = 26
// Encabezado y total quedan a la vista mientras la tabla hace scroll.
const CABEZA = 'sticky top-0 z-10 bg-[#f7f5ee]'
const PIE = 'bg-[#f7f5ee]'

const CAMPO = { bs: 'montoBs', tasa: 'tasa', usd: 'montoUsd' }

const fechaCorta = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '')

function textoDe(fila, col) {
  if (col === 'fecha') return fechaCorta(fila.fecha)
  if (col === 'descripcion' || col === 'nota') return fila[col]
  return formatoCelda(fila[CAMPO[col]], col === 'usd' ? 2 : 4)
}

function textoEdicion(fila, col) {
  const campo = CAMPO[col]
  if (!campo) return textoDe(fila, col)
  // Como en la hoja: la celda $ de un monto en Bs muestra "=Bs/tasa".
  if (col === 'usd' && fila.montoBs !== null && fila.tasa) {
    return `=${String(fila.montoBs).replace('.', ',')}/${String(fila.tasa).replace('.', ',')}`
  }
  return fila[campo] === null ? '' : String(fila[campo]).replace('.', ',')
}

/**
 * Celda editable. El texto se guarda como borrador mientras tiene el foco; las
 * numéricas y de fecha se aplican al salir (a medio escribir no son un número).
 */
function Celda({ fila, col, readOnly, onAplicar, onPegar, ...resto }) {
  const [enfocada, setEnfocada] = useState(false)
  const [borrador, setBorrador] = useState(null)
  // En ref además de estado: Enter aplica y mueve el foco en el mismo evento.
  const borradorRef = useRef(null)
  const inputRef = useRef(null)
  const inmediata = col === 'descripcion' || col === 'nota'

  // Al enfocar se selecciona todo, ya con el texto de edición puesto.
  useLayoutEffect(() => {
    if (enfocada) inputRef.current?.select()
  }, [enfocada])

  function escribir(texto) {
    borradorRef.current = texto
    setBorrador(texto)
  }

  function confirmar() {
    // Sin cambios no se aplica: pisaría lo que otra persona escribió mientras.
    const texto = borradorRef.current
    escribir(null)
    if (texto !== null && texto !== textoEdicion(fila, col)) onAplicar(texto)
  }

  const mostrado = enfocada ? textoEdicion(fila, col) : textoDe(fila, col)

  return (
    <input
      {...resto}
      ref={inputRef}
      readOnly={readOnly}
      title={col === 'usd' && fila.formula ? fila.formula : undefined}
      value={inmediata ? fila[col] : (borrador ?? mostrado)}
      onChange={(e) => (inmediata ? onAplicar(e.target.value) : escribir(e.target.value))}
      onFocus={() => {
        if (!readOnly && !inmediata) setEnfocada(true)
      }}
      onBlur={() => {
        confirmar()
        setEnfocada(false)
      }}
      onKeyDownCapture={(e) => {
        if (e.key === 'Enter') confirmar()
      }}
      onPaste={(e) => {
        const bloque = parsePegado(e.clipboardData.getData('text'))
        if (readOnly || (bloque.length <= 1 && (bloque[0]?.length ?? 0) <= 1)) return
        e.preventDefault()
        escribir(null)
        onPegar(bloque)
      }}
      className={`w-full bg-transparent px-2 py-1.5 text-[13px] text-[#111] outline-none focus:bg-[#fff6da] focus:shadow-[inset_0_0_0_2px_#FFB800] ${
        COLUMNAS[col].numero ? 'font-mono text-right' : ''
      }`}
    />
  )
}

/**
 * Una tabla del libro, con el manejo de una hoja de cálculo: Enter/flechas para
 * moverse, Enter en la última fila crea otra y pegar un bloque llena varias.
 */
export default function LibroTabla({
  titulo,
  rol,
  tablaId,
  filas,
  cartera = [],
  anio,
  canEdit,
  onCambiar,
  onBorrar,
  onRenombrar,
  onBorrarTabla,
  resumen,
  columnas: soloColumnas,
}) {
  const columnas = soloColumnas ?? columnasDe(rol)
  const tituloDe = (c) => ENCABEZADOS_POR_ROL[rol]?.[c] ?? COLUMNAS[c].titulo
  const ancho =
    columnas.reduce((t, c) => t + COLUMNAS[c].ancho, 0) + (canEdit ? ANCHO_BORRAR : 0) + 2
  const tablaRef = useRef(null)
  const focoRef = useRef(null)
  const [porBorrar, setPorBorrar] = useState(null)
  const [borrandoTabla, setBorrandoTabla] = useState(false)

  const saldo = columnas.includes('saldo') ? saldos(filas) : null
  const siguienteOrden = () => filas.reduce((m, f) => Math.max(m, f.orden), 0) + 1

  function enfocar(fila, col) {
    const el = tablaRef.current?.querySelector(`[data-fila="${fila}"][data-col="${col}"]`)
    el?.focus()
    return Boolean(el)
  }

  useEffect(() => {
    if (focoRef.current && enfocar(...focoRef.current)) focoRef.current = null
  })

  function agregar(col = columnas[0]) {
    focoRef.current = [filas.length, col]
    onCambiar([nuevaFila(tablaId, siguienteOrden())])
  }

  function pegar(filaIdx, col, bloque) {
    const desde = columnas.indexOf(col)
    let orden = siguienteOrden()
    const cambiadas = bloque.map((celdas, i) => {
      let fila = filas[filaIdx + i] ?? nuevaFila(tablaId, orden++)
      celdas.forEach((texto, j) => {
        const destino = columnas[desde + j]
        if (!destino || COLUMNAS[destino].calculada || texto.trim() === '') return
        // El $ pegado junto a Bs y tasa ya está calculado: no los borra.
        if (destino === 'usd' && !texto.trim().startsWith('=') && fila.montoBs && fila.tasa) return
        fila = aplicarCelda(fila, destino, texto.trim(), anio)
      })
      return fila
    })
    onCambiar(cambiadas)
  }

  function teclas(e) {
    const el = e.target
    const fila = Number(el.dataset.fila)
    const col = el.dataset.col
    if (!col) return
    const editables = columnas.filter((c) => !COLUMNAS[c].calculada)
    const todo = el.selectionStart === 0 && el.selectionEnd === el.value.length
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault()
      if (!enfocar(fila + 1, col) && e.key === 'Enter' && canEdit) agregar(col)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      enfocar(fila - 1, col)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const paso = e.key === 'ArrowRight' ? 1 : -1
      const enBorde =
        todo ||
        (el.selectionStart === el.selectionEnd &&
          el.selectionStart === (paso > 0 ? el.value.length : 0))
      const destino = editables[editables.indexOf(col) + paso]
      if (enBorde && destino) {
        e.preventDefault()
        enfocar(fila, destino)
      }
    }
  }

  const pie = {
    bs: columnas.includes('bs') ? formatoCelda(sumar(filas, 'montoBs')) : '',
    usd: columnas.includes('usd') ? formatoUsd(sumar(filas)) : '',
    pct:
      columnas.includes('pct') && filas.length
        ? `${(
            filas.reduce(
              (t, f) =>
                t +
                (rol === 'cartera'
                  ? pctDeCartera([f.id], cartera)
                  : pctDeCartera(f.carteraIds, cartera)),
              0,
            ) * 100
          ).toFixed(1)}%`
        : '',
  }
  // Clientes lleva dos líneas al pie: lo ya pagado y el total facturado.
  const pagadas = rol === 'cartera' ? filas.filter((f) => f.pagado) : []
  const pies =
    rol === 'cartera'
      ? [
          {
            id: 'pagado',
            descripcion: `${pagadas.length} de ${filas.length} pagados`,
            usd: formatoUsd(sumar(pagadas)),
            pct: `${(
              pctDeCartera(
                pagadas.map((f) => f.id),
                cartera,
              ) * 100
            ).toFixed(1)}%`,
          },
          { ...pie, id: 'facturado', descripcion: 'Facturado' },
        ]
      : [{ ...pie, id: 'total', [columnas[0]]: pie[columnas[0]] || 'Total' }]

  return (
    <section
      className="bg-white border border-[#e0ddd4] rounded-2xl"
      style={{ width: ancho }}
      aria-label={titulo}
    >
      <header className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[#ece9df]">
        {onRenombrar && canEdit ? (
          <input
            defaultValue={titulo}
            key={titulo}
            aria-label="Nombre de la tabla"
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v && v !== titulo) onRenombrar(v)
            }}
            className="text-[15px] font-bold text-[#111] bg-transparent outline-none rounded px-1 -mx-1 focus:bg-[#fff6da]"
          />
        ) : (
          <h2 className="text-[15px] font-bold text-[#111]">{titulo}</h2>
        )}
        {resumen}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canEdit && onBorrarTabla && (
            <button
              type="button"
              onClick={() => setBorrandoTabla(true)}
              className="text-[12.5px] font-semibold text-[#999] hover:text-red-600"
            >
              Eliminar tabla
            </button>
          )}
        </div>
      </header>

      <div className="max-h-[65vh] overflow-auto" ref={tablaRef} onKeyDown={teclas}>
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            {columnas.map((c) => (
              <col key={c} style={{ width: COLUMNAS[c].ancho }} />
            ))}
            {canEdit && <col style={{ width: ANCHO_BORRAR }} />}
          </colgroup>
          <thead>
            <tr>
              {columnas.map((c) => (
                <th
                  key={c}
                  className={`${CABEZA} ${COLUMNAS[c].numero ? 'text-right' : 'text-left'} px-2 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#888] border-b border-r border-[#ece9df]`}
                >
                  {tituloDe(c)}
                </th>
              ))}
              {canEdit && <th className={`${CABEZA} border-b border-[#ece9df]`} />}
            </tr>
          </thead>
          <tbody>
            {filas.map((fila, i) => (
              <tr key={fila.id} className="group border-b border-[#f0ede3]">
                {columnas.map((c) => (
                  <td
                    key={c}
                    className={`border-r border-[#f0ede3] p-0 ${
                      rol === 'cartera' && fila.pagado && c !== 'pct' ? 'bg-[#dff3e0]' : ''
                    }`}
                  >
                    {c === 'pagado' ? (
                      <label className="flex items-center justify-center py-1.5">
                        <input
                          type="checkbox"
                          checked={fila.pagado}
                          // Pagado sin monto no se puede marcar, pero sí desmarcar.
                          disabled={!canEdit || (!fila.pagado && !fila.montoUsd)}
                          title={
                            canEdit && !fila.pagado && !fila.montoUsd
                              ? 'Ponle un monto al cliente para marcarlo como pagado'
                              : undefined
                          }
                          aria-label={`Pagó, fila ${i + 1}`}
                          onChange={(e) => onCambiar([{ ...fila, pagado: e.target.checked }])}
                          className="h-4 w-4 accent-[#2e9e4f]"
                        />
                      </label>
                    ) : c === 'cubre' ? (
                      <CubreSelector
                        ids={fila.carteraIds}
                        cartera={cartera}
                        disabled={!canEdit}
                        label={`Cubre, fila ${i + 1}`}
                        onChange={(carteraIds) => onCambiar([{ ...fila, carteraIds }])}
                      />
                    ) : c === 'pct' ? (
                      <p className="px-2 py-1.5 text-right font-mono text-[12.5px] text-[#888]">
                        {(
                          pctDeCartera(rol === 'cartera' ? [fila.id] : fila.carteraIds, cartera) *
                          100
                        ).toFixed(1)}
                        %
                      </p>
                    ) : c === 'saldo' ? (
                      <p className="px-2 py-1.5 text-right font-mono text-[13px] font-semibold text-[#111] bg-[#faf9f4]">
                        {formatoUsd(saldo[i])}
                      </p>
                    ) : (
                      <Celda
                        fila={fila}
                        col={c}
                        readOnly={!canEdit}
                        data-fila={i}
                        data-col={c}
                        aria-label={`${tituloDe(c)}, fila ${i + 1}`}
                        onAplicar={(texto) => {
                          const nueva = aplicarCelda(fila, c, texto, anio)
                          if (nueva !== fila) onCambiar([nueva])
                        }}
                        onPegar={(bloque) => pegar(i, c, bloque)}
                      />
                    )}
                  </td>
                ))}
                {canEdit && (
                  <td className="text-center">
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={`Eliminar fila ${i + 1}`}
                      onClick={() => (filaVacia(fila) ? onBorrar(fila) : setPorBorrar(fila))}
                      className="text-[#ccc] hover:text-red-600 px-1"
                    >
                      ×
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          {filas.length > 0 && (
            <tfoot className="sticky bottom-0">
              {pies.map(({ id, ...celdas }) => (
                <tr key={id}>
                  {columnas.map((c) => (
                    <td
                      key={c}
                      className={`${PIE} px-1 py-1.5 font-mono text-[12px] font-bold whitespace-nowrap ${
                        COLUMNAS[c].numero ? 'text-right' : 'text-left pl-2'
                      } ${id === 'pagado' ? 'text-[#2e7d32]' : 'text-[#111]'}`}
                    >
                      {celdas[c]}
                    </td>
                  ))}
                  {canEdit && <td className={PIE} />}
                </tr>
              ))}
            </tfoot>
          )}
        </table>
      </div>

      {canEdit ? (
        <button
          type="button"
          onClick={() => agregar()}
          className="w-full text-left px-4 py-2 text-[13px] font-semibold text-[#888] hover:text-[#111] hover:bg-[#faf9f4] rounded-b-2xl"
        >
          + Fila
        </button>
      ) : (
        filas.length === 0 && <p className="px-4 py-3 text-[13px] text-[#999]">Sin filas.</p>
      )}

      {porBorrar && (
        <ConfirmDeleteDialog
          itemName={porBorrar.descripcion || 'esta fila'}
          itemLabel="fila"
          onCancel={() => setPorBorrar(null)}
          onConfirm={() => {
            onBorrar(porBorrar)
            setPorBorrar(null)
          }}
        />
      )}
      {borrandoTabla && (
        <ConfirmDeleteDialog
          itemName={titulo}
          itemLabel="tabla"
          onCancel={() => setBorrandoTabla(false)}
          onConfirm={() => {
            onBorrarTabla()
            setBorrandoTabla(false)
          }}
        />
      )}
    </section>
  )
}

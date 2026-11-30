import { useEffect, useState } from 'react'
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import KpiCard from '../common/KpiCard'
import { loadTendencia } from './libroApi'
import {
  formatoCelda,
  formatoUsd,
  pendientesPorCobrar,
  resumenMes,
  tendencia,
  topGastos,
} from '../../utils/finanzasLibro'

const nombreMes = (clave) => {
  const [y, m] = clave.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('es-VE', { month: 'short', year: '2-digit' })
}

function Bloque({ titulo, children }) {
  return (
    <section className="bg-white border border-[#e0ddd4] rounded-2xl p-4">
      <h2 className="text-[15px] font-bold text-[#111] mb-3">{titulo}</h2>
      {children}
    </section>
  )
}

function Filas({ items, vacio }) {
  if (!items.length) return <p className="text-[13px] text-[#999]">{vacio}</p>
  return (
    <ul className="divide-y divide-[#f0ede3] max-h-72 overflow-y-auto">
      {items.map((i) => (
        <li key={i.id} className="flex justify-between gap-3 py-1.5 text-[13px]">
          <span className="truncate text-[#333]">{i.nombre}</span>
          <span className="font-mono text-[#111]">{formatoUsd(i.total)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Lo que ve dirección: todo se calcula del libro, no se captura nada aquí. */
export default function DashboardView({ companyId, year, month, tablas, filas, pcts }) {
  const [historia, setHistoria] = useState([])

  useEffect(() => {
    let vigente = true
    loadTendencia(companyId, year, month).then((h) => {
      if (vigente && !h.error) setHistoria(tendencia(h.tablas, h.filas))
    })
    return () => {
      vigente = false
    }
  }, [companyId, year, month])

  const r = resumenMes(tablas, filas, pcts)
  const sufijo = `?mes=${year}-${String(month).padStart(2, '0')}`
  const aRelacion = `/finanzas/relacion${sufijo}`
  const aDistribucion = `/finanzas/distribucion${sufijo}`
  const aCuentas = `/finanzas/cuentas${sufijo}`

  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Cartera del mes" value={formatoUsd(r.cartera)} to={aRelacion} />
        <KpiCard
          label="Cobrado en divisa"
          value={formatoUsd(r.cobradoDivisa)}
          sub={`+ Bs ${formatoCelda(r.cobradoBs)}`}
          to={aRelacion}
        />
        <KpiCard
          label="Cobranza"
          value={`${(r.pctCobranza * 100).toFixed(1)}%`}
          sub={`Pendiente ${formatoUsd(r.pendiente)}`}
          to={aRelacion}
        />
        <KpiCard
          label="Gastos"
          value={formatoUsd(r.gastos)}
          sub={`Disponible ${formatoUsd(r.disponibleGastos)} de ${formatoUsd(r.presupuestoGastos)}`}
          accent={r.disponibleGastos < 0 ? '#dc2626' : '#111'}
          to={aDistribucion}
        />
        <KpiCard
          label={`Ganancia asignada (${pcts.ganancia}%)`}
          value={formatoUsd(r.ganancia)}
          to={aDistribucion}
        />
        <KpiCard
          label={`Socios asignado (${pcts.socios}%)`}
          value={formatoUsd(r.socios)}
          to={aDistribucion}
        />
        <KpiCard
          label="Cuenta Ganancia"
          value={formatoUsd(r.cuentaGanancia)}
          sub={`Cuenta Socios ${formatoUsd(r.cuentaSocios)}`}
          to={aCuentas}
        />
        <KpiCard label="Ingresos extra" value={formatoUsd(r.ingresosExtra)} to={aRelacion} />
      </div>

      <Bloque titulo="Últimos meses">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={historia.map((h) => ({ ...h, mes: nombreMes(h.mes) }))}>
              <XAxis dataKey="mes" tick={{ fontSize: 12, fontFamily: 'DM Mono' }} />
              <YAxis tick={{ fontSize: 12, fontFamily: 'DM Mono' }} width={60} />
              <Tooltip formatter={(v) => formatoUsd(v)} />
              <Legend />
              <Bar dataKey="cartera" name="Cartera" fill="#d8d4c8" radius={[4, 4, 0, 0]} />
              <Bar dataKey="cobrado" name="Cartera cobrada" fill="#FFB800" radius={[4, 4, 0, 0]} />
              <Bar dataKey="gastos" name="Gastos" fill="#111" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Bloque>

      <div className="grid gap-4 lg:grid-cols-2">
        <Bloque titulo="Mayores gastos del mes">
          <Filas
            vacio="Sin gastos cargados."
            items={topGastos(tablas, filas).map((g) => ({ ...g, id: g.nombre }))}
          />
        </Bloque>
        <Bloque titulo="Pendiente por cobrar">
          <Filas
            vacio="Toda la cartera está cubierta."
            items={pendientesPorCobrar(tablas, filas)
              .map((f) => ({ id: f.id, nombre: f.descripcion, total: f.montoUsd }))
              .sort((a, b) => (b.total ?? 0) - (a.total ?? 0))}
          />
        </Bloque>
      </div>
    </div>
  )
}

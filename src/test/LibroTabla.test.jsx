import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { vi } from 'vitest'
import LibroTabla from '../components/finanzas/LibroTabla'
import { nuevaFila } from '../utils/finanzasLibro'

function Banco({ inicial, espia = () => {}, canEdit = true, rol = 'libre' }) {
  const [filas, setFilas] = useState(inicial)
  return (
    <LibroTabla
      titulo="Gastos"
      rol={rol}
      tablaId="t"
      filas={filas}
      anio={2026}
      canEdit={canEdit}
      onCambiar={(cambiadas) => {
        espia(cambiadas)
        setFilas((act) => {
          const m = new Map(cambiadas.map((f) => [f.id, f]))
          return [
            ...act.map((f) => m.get(f.id) ?? f),
            ...cambiadas.filter((f) => !act.some((a) => a.id === f.id)),
          ]
        })
      }}
      onBorrar={(fila) => setFilas((act) => act.filter((f) => f.id !== fila.id))}
    />
  )
}

const unaFila = (extra) => [{ ...nuevaFila('t', 1), ...extra }]

describe('LibroTabla', () => {
  it('aplica una fórmula al salir de la celda y totaliza', async () => {
    const user = userEvent.setup()
    render(<Banco inicial={unaFila({ descripcion: 'AGUAS' })} />)
    const usd = screen.getByLabelText('$, fila 1')
    await user.click(usd)
    await user.keyboard('=1500/10')
    await user.tab()
    // La celda con foco muestra el número sin formato, listo para editar.
    const bs = screen.getByLabelText('Bs, fila 1')
    expect(bs).toHaveFocus()
    expect(bs).toHaveValue('1500')
    await user.tab()
    expect(bs).toHaveValue('1.500')
    expect(screen.getByLabelText('Tasa, fila 1')).toHaveValue('10')
    expect(usd).toHaveValue('150')
  })

  it('Enter en la última fila crea otra y la enfoca', async () => {
    const user = userEvent.setup()
    render(<Banco inicial={unaFila({ descripcion: 'AGUAS' })} />)
    await user.click(screen.getByLabelText('Descripción, fila 1'))
    await user.keyboard('{Enter}')
    expect(screen.getByLabelText('Descripción, fila 2')).toHaveFocus()
  })

  it('pegar un bloque llena varias filas', () => {
    render(<Banco inicial={unaFila()} />)
    fireEvent.paste(screen.getByLabelText('Fecha, fila 1'), {
      clipboardData: { getData: () => '02/11\tAGUAS\t\t1.500\t889,57\n03/11\tTDC\t\t200\t10\n' },
    })
    expect(screen.getByLabelText('Descripción, fila 2')).toHaveValue('TDC')
    expect(screen.getByLabelText('$, fila 2')).toHaveValue('20')
    expect(screen.getByLabelText('Fecha, fila 1')).toHaveValue('02/11')
  })

  it('pegar fecha, descripción y $ como en la hoja deja el monto en $', () => {
    render(<Banco rol="gasto" inicial={unaFila()} />)
    fireEvent.paste(screen.getByLabelText('Fecha, fila 1'), {
      clipboardData: { getData: () => '05/11\tGASOLINA VAN\t$29,05\n' },
    })
    expect(screen.getByLabelText('$, fila 1')).toHaveValue('29,05')
    expect(screen.queryByLabelText('Bs, fila 1')).not.toBeInTheDocument()
  })

  it('la celda $ de un monto en Bs muestra la fórmula al enfocarla, como en la hoja', async () => {
    const user = userEvent.setup()
    const espia = vi.fn()
    render(
      <Banco
        rol="gasto"
        espia={espia}
        inicial={unaFila({ montoBs: 1500, tasa: 889.57, montoUsd: 1.6862 })}
      />,
    )
    const usd = screen.getByLabelText('$, fila 1')
    await user.click(usd)
    expect(usd).toHaveValue('=1500/889,57')
    await user.tab()
    expect(usd).toHaveValue('1,69')
    expect(espia).not.toHaveBeenCalled()
  })

  it('salir de una celda sin cambiarla no escribe nada', async () => {
    const user = userEvent.setup()
    const espia = vi.fn()
    render(<Banco inicial={unaFila({ montoUsd: 5 })} espia={espia} />)
    await user.click(screen.getByLabelText('$, fila 1'))
    await user.tab()
    expect(espia).not.toHaveBeenCalled()
  })

  it('sin permiso es de solo lectura', () => {
    render(<Banco inicial={unaFila({ descripcion: 'AGUAS' })} canEdit={false} />)
    expect(screen.getByLabelText('Descripción, fila 1')).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: '+ Fila' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Eliminar fila 1' })).not.toBeInTheDocument()
  })
  it('el check "pagó" de Clientes marca la fila, la pinta y cuenta en el pie', async () => {
    const user = userEvent.setup()
    const espia = vi.fn()
    render(
      <Banco
        rol="cartera"
        espia={espia}
        inicial={unaFila({ descripcion: 'SIEC', montoUsd: 100 })}
      />,
    )
    const check = screen.getByLabelText('Pagó, fila 1')
    expect(check).not.toBeChecked()
    expect(screen.getByText('0/1')).toBeInTheDocument()
    await user.click(check)
    expect(espia).toHaveBeenCalledWith([expect.objectContaining({ pagado: true })])
    expect(screen.getByLabelText('Pagó, fila 1')).toBeChecked()
    expect(screen.getByText('1/1')).toBeInTheDocument()
    expect(screen.getByLabelText('Pagó, fila 1').closest('td')).toHaveClass('bg-[#dff3e0]')
  })

  it('sin permiso el check "pagó" está deshabilitado', () => {
    render(<Banco rol="cartera" inicial={unaFila({ pagado: true })} canEdit={false} />)
    expect(screen.getByLabelText('Pagó, fila 1')).toBeDisabled()
  })
})

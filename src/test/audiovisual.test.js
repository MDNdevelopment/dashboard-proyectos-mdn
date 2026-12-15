import { describe, it, expect } from 'vitest'
import {
  grillaStatus,
  nextAgendaDeadline,
  formatCodes,
  formatTime12,
  resourceName,
  resourceNames,
  canEditPiezasForPauta,
  leadLineIdsFor,
  canActOnEditorGroup,
  requesterName,
  pautasInScope,
  pautasInMonth,
  monthLabel,
  agendaSortKey,
  sortAgenda,
  briefComplete,
  pautaErrorMessage,
  aggregatePiezasByLine,
  aggregateResourcePerformance,
  sumPiezasForLine,
  sumPiezasVideoForLine,
  sumPiezasVideoBreakdownForLine,
  sumCnpAudiovisual,
  generateAgendaText,
  generateDayAgendaText,
  piezasProgress,
  piezasUnidadesActivas,
  piezasByEditor,
  piezaUnidades,
  piezaListas,
  editorNames,
  piezasPorFormato,
  setPiezaFormatoCount,
  sumPiezasPorFormato,
  formatoBreakdownLabel,
  isExternalId,
  externalAsUser,
  externalUsersForRole,
  timeRangesOverlap,
  assumedEnd,
  horaPautaNoPosterior,
  horasPautaLabel,
  resourceConflicts,
  salidasVinculables,
  hermanasDeSalida,
  RESOURCE_DAILY_LIMIT,
  usaEditadasFinDeMes,
  muestraPendientesPrevios,
  inicioMesISO,
  finDeMesISO,
  inicioCorteISO,
  listasAFechaPorPauta,
  withEditadasAFecha,
  piezasByPautaAFecha,
  pendientesPrevios,
} from '../utils/audiovisual'

function pauta(overrides = {}) {
  return {
    id: 'p1',
    client_id: 'c1',
    client_name: 'Cliente 1',
    line_id: 'l1',
    tema: '',
    place: '',
    pauta_date: null,
    salida: null,
    llegada: null,
    formats: [],
    graba_user_id: null,
    graba_other: null,
    edita_user_id: null,
    edita_other: null,
    attendee_ids: [],
    link: '',
    grilla_delivered_at: null,
    piezas_desc: '',
    status: 'solicitada',
    submitted: false,
    piezas_totales: 0,
    piezas_editadas: 0,
    ...overrides,
  }
}

const TODAY = new Date(2026, 6, 15) // 15 jul 2026 (miércoles)

describe('grillaStatus', () => {
  it('sin fecha de pauta → pendiente', () => {
    expect(grillaStatus(pauta({ pauta_date: null }), TODAY)).toBe('pendiente')
  })

  it('entregada a tiempo (≤ 2 días antes) → lista', () => {
    const p = pauta({ pauta_date: '2026-07-20', grilla_delivered_at: '2026-07-18' })
    expect(grillaStatus(p, TODAY)).toBe('lista')
  })

  it('entregada un día antes (dentro del tope de 1 día, pero ya no de 2) → incumple', () => {
    const p = pauta({ pauta_date: '2026-07-20', grilla_delivered_at: '2026-07-19' })
    expect(grillaStatus(p, TODAY)).toBe('incumple')
  })

  it('entregada tarde (mismo día o después del tope) → incumple', () => {
    const p = pauta({ pauta_date: '2026-07-20', grilla_delivered_at: '2026-07-20' })
    expect(grillaStatus(p, TODAY)).toBe('incumple')
  })

  it('sin entregar y la fecha de la pauta ya pasó → incumple', () => {
    const p = pauta({ pauta_date: '2026-07-10', grilla_delivered_at: null })
    expect(grillaStatus(p, TODAY)).toBe('incumple')
  })

  it('sin entregar y la fecha de la pauta aún no llega → pendiente', () => {
    const p = pauta({ pauta_date: '2026-07-25', grilla_delivered_at: null })
    expect(grillaStatus(p, TODAY)).toBe('pendiente')
  })
})

describe('nextAgendaDeadline', () => {
  it('si hoy es jueves, el cierre es hoy mismo', () => {
    const thursday = new Date(2026, 6, 16) // 16 jul 2026 es jueves
    const { deadline } = nextAgendaDeadline(thursday)
    expect(deadline.getDay()).toBe(4)
    expect(deadline.getDate()).toBe(16)
  })

  it('si hoy es miércoles, el cierre es el jueves siguiente', () => {
    const { deadline } = nextAgendaDeadline(TODAY) // miércoles 15
    expect(deadline.getDay()).toBe(4)
    expect(deadline.getDate()).toBe(16)
  })

  it('la semana agendada empieza el lunes después del cierre', () => {
    const { deadline, weekStart, weekEnd } = nextAgendaDeadline(TODAY)
    expect(weekStart.getDay()).toBe(1)
    expect(weekStart.getTime()).toBeGreaterThan(deadline.getTime())
    expect(weekEnd.getDay()).toBe(0)
  })
})

describe('formatCodes', () => {
  it('respeta el orden fijo V/R/F', () => {
    expect(formatCodes(pauta({ formats: ['F', 'V'] }))).toBe('V/F')
  })

  it('sin formatos → cadena vacía', () => {
    expect(formatCodes(pauta({ formats: [] }))).toBe('')
  })
})

describe('formatTime12', () => {
  it('convierte horas de Postgres (HH:MM:SS) a 12h', () => {
    expect(formatTime12('09:05:00')).toBe('09:05 A.M.')
    expect(formatTime12('08:30:00')).toBe('08:30 A.M.')
    expect(formatTime12('15:30:00')).toBe('03:30 P.M.')
    expect(formatTime12('00:00:00')).toBe('12:00 A.M.')
    expect(formatTime12('12:00:00')).toBe('12:00 P.M.')
  })

  it('vacío → cadena vacía', () => {
    expect(formatTime12(null)).toBe('')
    expect(formatTime12('')).toBe('')
  })
})

describe('resourceName', () => {
  const usersById = new Map([['u1', { first_name: 'Lizdania', last_name: 'Pérez' }]])

  it('resuelve el empleado asignado', () => {
    const p = pauta({ graba_user_id: 'u1' })
    expect(resourceName(p, 'graba', usersById)).toBe('Lizdania Pérez')
  })

  it('usa el texto libre de tercero cuando no hay empleado asignado', () => {
    const p = pauta({ edita_user_id: null, edita_other: 'Freelance X' })
    expect(resourceName(p, 'edita', usersById)).toBe('Freelance X')
  })

  it('sin recurso asignado → null', () => {
    expect(resourceName(pauta(), 'graba', usersById)).toBeNull()
  })
})

describe('resourceNames', () => {
  const usersById = new Map([
    ['u1', { first_name: 'Lizdania', last_name: 'Pérez' }],
    ['u2', { first_name: 'Georgina', last_name: 'Ríos' }],
  ])

  it('resuelve varios recursos asignados', () => {
    const p = pauta({ recurso_ids: ['u1', 'u2'] })
    expect(resourceNames(p, usersById)).toEqual(['Lizdania Pérez', 'Georgina Ríos'])
  })

  it('sin recursos asignados → array vacío', () => {
    expect(resourceNames(pauta(), usersById)).toEqual([])
  })

  it('ignora ids que no resuelven a ningún empleado', () => {
    const p = pauta({ recurso_ids: ['u1', 'u9'] })
    expect(resourceNames(p, usersById)).toEqual(['Lizdania Pérez'])
  })
})

describe('canEditPiezasForPauta', () => {
  it('quien coordina puede editar, aunque no sea el recurso asignado', () => {
    const p = pauta({ recurso_ids: ['otro'] })
    expect(canEditPiezasForPauta({ canCoordinate: true, userId: 'yo', pauta: p })).toBe(true)
  })

  it('el recurso asignado a la pauta puede editar', () => {
    const p = pauta({ recurso_ids: ['yo', 'otro'] })
    expect(canEditPiezasForPauta({ canCoordinate: false, userId: 'yo', pauta: p })).toBe(true)
  })

  it('un usuario del depto que no es el recurso asignado no puede editar', () => {
    const p = pauta({ recurso_ids: ['otro'] })
    expect(canEditPiezasForPauta({ canCoordinate: false, userId: 'yo', pauta: p })).toBe(false)
  })

  it('sin recurso_ids (vacío o ausente) → false para quien no coordina', () => {
    expect(
      canEditPiezasForPauta({
        canCoordinate: false,
        userId: 'yo',
        pauta: pauta({ recurso_ids: [] }),
      }),
    ).toBe(false)
    expect(
      canEditPiezasForPauta({
        canCoordinate: false,
        userId: 'yo',
        pauta: pauta({ recurso_ids: undefined }),
      }),
    ).toBe(false)
  })

  it('recurso externo (ext:) no otorga permiso a ningún empleado real', () => {
    // auth.uid() de un empleado nunca coincide con el prefijo 'ext:', así que
    // un recurso externo asignado no habilita a nadie a editar piezas.
    const p = pauta({ recurso_ids: ['ext:abc123'] })
    expect(canEditPiezasForPauta({ canCoordinate: false, userId: 'yo', pauta: p })).toBe(false)
  })

  it('sin userId o sin pauta → false', () => {
    const p = pauta({ recurso_ids: ['yo'] })
    expect(canEditPiezasForPauta({ canCoordinate: false, userId: null, pauta: p })).toBe(false)
    expect(canEditPiezasForPauta({ canCoordinate: false, userId: 'yo', pauta: null })).toBe(false)
  })

  it('quien tiene audiovisual.pautas.gestion puede editar sin ser el recurso asignado', () => {
    const p = pauta({ recurso_ids: ['otro'] })
    expect(
      canEditPiezasForPauta({
        canCoordinate: false,
        canGestionPautas: true,
        userId: 'yo',
        pauta: p,
      }),
    ).toBe(true)
  })

  it('sin canCoordinate ni canGestionPautas, y sin ser el recurso asignado → false', () => {
    const p = pauta({ recurso_ids: ['otro'] })
    expect(
      canEditPiezasForPauta({
        canCoordinate: false,
        canGestionPautas: false,
        userId: 'yo',
        pauta: p,
      }),
    ).toBe(false)
  })

  it('la jefa de la línea de la pauta puede editar sin ser el recurso asignado', () => {
    const p = pauta({ recurso_ids: ['otro'], line_id: 'linea-1' })
    expect(
      canEditPiezasForPauta({
        canCoordinate: false,
        userId: 'jefa',
        pauta: p,
        leadLineIds: ['linea-1'],
      }),
    ).toBe(true)
  })

  it('la jefa de OTRA línea no puede editar la pauta', () => {
    const p = pauta({ recurso_ids: ['otro'], line_id: 'linea-1' })
    expect(
      canEditPiezasForPauta({
        canCoordinate: false,
        userId: 'jefa',
        pauta: p,
        leadLineIds: ['linea-2'],
      }),
    ).toBe(false)
  })

  it('pauta sin línea (Independientes) no tiene jefa: queda reservada a coordinación', () => {
    const p = pauta({ recurso_ids: ['otro'], line_id: null })
    expect(
      canEditPiezasForPauta({
        canCoordinate: false,
        userId: 'jefa',
        pauta: p,
        leadLineIds: ['linea-1'],
      }),
    ).toBe(false)
  })

  it('leadLineIds ausente no rompe el gate existente', () => {
    const p = pauta({ recurso_ids: ['yo'], line_id: 'linea-1' })
    expect(canEditPiezasForPauta({ canCoordinate: false, userId: 'yo', pauta: p })).toBe(true)
    expect(canEditPiezasForPauta({ canCoordinate: false, userId: 'otro', pauta: p })).toBe(false)
  })
})

describe('leadLineIdsFor', () => {
  const lines = [
    { id: 'l1', lead_user_id: 'jefa-1' },
    { id: 'l2', lead_user_id: 'jefa-2' },
    { id: 'l3', lead_user_id: null },
  ]

  it('devuelve solo las líneas donde el usuario es jefa', () => {
    expect(leadLineIdsFor(lines, 'jefa-1')).toEqual(['l1'])
  })

  it('devuelve [] para quien no lidera ninguna línea', () => {
    expect(leadLineIdsFor(lines, 'alguien')).toEqual([])
  })

  it('sin userId o sin líneas → []', () => {
    expect(leadLineIdsFor(lines, null)).toEqual([])
    expect(leadLineIdsFor(undefined, 'jefa-1')).toEqual([])
  })

  it('una línea sin jefa nunca se atribuye a un usuario sin id', () => {
    expect(leadLineIdsFor(lines, undefined)).toEqual([])
  })
})

describe('canActOnEditorGroup', () => {
  it('canEditPiezas en true siempre gana, sin importar el editor del bloque', () => {
    expect(canActOnEditorGroup({ canEditPiezas: true, userId: 'yo', editorId: 'otro' })).toBe(true)
  })

  it('el editor asignado al bloque puede accionarlo aunque no tenga canEditPiezas', () => {
    expect(canActOnEditorGroup({ canEditPiezas: false, userId: 'yo', editorId: 'yo' })).toBe(true)
  })

  it('sin canEditPiezas y sin ser el editor del bloque → false', () => {
    expect(canActOnEditorGroup({ canEditPiezas: false, userId: 'yo', editorId: 'otro' })).toBe(
      false,
    )
  })

  it('sin userId o sin editorId → false (salvo canEditPiezas)', () => {
    expect(canActOnEditorGroup({ canEditPiezas: false, userId: null, editorId: 'otro' })).toBe(
      false,
    )
    expect(canActOnEditorGroup({ canEditPiezas: false, userId: 'yo', editorId: null })).toBe(false)
  })
})

describe('requesterName', () => {
  const usersById = new Map([['u1', { first_name: 'Georgina', last_name: 'Ríos' }]])

  it('resuelve el nombre de quien creó la pauta', () => {
    const p = pauta({ created_by: 'u1' })
    expect(requesterName(p, usersById)).toBe('Georgina Ríos')
  })

  it('sin created_by o usuario no encontrado → null', () => {
    expect(requesterName(pauta({ created_by: null }), usersById)).toBeNull()
    expect(requesterName(pauta({ created_by: 'u9' }), usersById)).toBeNull()
  })
})

describe('pautasInScope', () => {
  const pautas = [pauta({ id: 'p1', line_id: 'l1' }), pauta({ id: 'p2', line_id: 'l2' })]

  it('sin lineId, devuelve todas', () => {
    expect(pautasInScope(pautas, null)).toHaveLength(2)
  })

  it('con lineId, filtra por línea', () => {
    expect(pautasInScope(pautas, 'l1').map((p) => p.id)).toEqual(['p1'])
  })

  describe('línea general "Independientes" (cuentas sin línea)', () => {
    const conYSin = [pauta({ id: 'p1', line_id: 'l1' }), pauta({ id: 'p-sin', line_id: null })]

    it('resuelve las pautas sin línea a la línea general', () => {
      expect(pautasInScope(conYSin, 'l-gen', 'l-gen').map((p) => p.id)).toEqual(['p-sin'])
    })

    it('una línea real no absorbe las pautas sin línea', () => {
      expect(pautasInScope(conYSin, 'l1', 'l-gen').map((p) => p.id)).toEqual(['p1'])
    })

    it('sin generalLineId, las pautas sin línea no caen en ninguna línea (comportamiento previo)', () => {
      expect(pautasInScope(conYSin, 'l1')).toHaveLength(1)
      expect(pautasInScope(conYSin, null)).toHaveLength(2)
    })
  })
})

describe('pautasInMonth', () => {
  it('filtra por año/mes de pauta_date', () => {
    const pautas = [
      pauta({ id: 'p1', pauta_date: '2026-07-15' }),
      pauta({ id: 'p2', pauta_date: '2026-08-02' }),
    ]
    expect(pautasInMonth(pautas, 2026, 7).map((p) => p.id)).toEqual(['p1'])
    expect(pautasInMonth(pautas, 2026, 8).map((p) => p.id)).toEqual(['p2'])
  })

  it('las pautas sin pauta_date se mantienen visibles en cualquier mes', () => {
    const pautas = [
      pauta({ id: 'p1', pauta_date: null }),
      pauta({ id: 'p2', pauta_date: '2026-08-02' }),
    ]
    expect(pautasInMonth(pautas, 2026, 7).map((p) => p.id)).toEqual(['p1'])
    expect(pautasInMonth(pautas, 2026, 12).map((p) => p.id)).toEqual(['p1'])
  })

  it('una pauta de otro mes no aparece', () => {
    const pautas = [pauta({ id: 'p1', pauta_date: '2026-08-02' })]
    expect(pautasInMonth(pautas, 2026, 7).map((p) => p.id)).toEqual([])
  })
})

describe('monthLabel', () => {
  it('devuelve mes y año en español', () => {
    expect(monthLabel('2026-09-15')).toMatch(/septiembre/i)
    expect(monthLabel('2026-09-15')).toMatch(/2026/)
  })

  it('vacío si no hay fecha', () => {
    expect(monthLabel(null)).toBe('')
  })
})

describe('sortAgenda', () => {
  it('ordena por fecha y luego por hora de salida', () => {
    const pautas = [
      pauta({ id: 'p1', pauta_date: '2026-07-20', salida: '10:00' }),
      pauta({ id: 'p2', pauta_date: '2026-07-15', salida: '14:00' }),
      pauta({ id: 'p3', pauta_date: '2026-07-15', salida: '09:00' }),
    ]
    expect(sortAgenda(pautas).map((p) => p.id)).toEqual(['p3', 'p2', 'p1'])
  })

  it('las pautas sin fecha quedan al final', () => {
    const pautas = [
      pauta({ id: 'p1', pauta_date: null }),
      pauta({ id: 'p2', pauta_date: '2026-07-15', salida: '09:00' }),
    ]
    expect(sortAgenda(pautas).map((p) => p.id)).toEqual(['p2', 'p1'])
  })

  it('es estable: pautas con la misma clave conservan siempre el mismo orden relativo', () => {
    const pautas = [
      pauta({ id: 'pb', pauta_date: '2026-07-15', salida: '09:00' }),
      pauta({ id: 'pa', pauta_date: '2026-07-15', salida: '09:00' }),
    ]
    const once = sortAgenda(pautas).map((p) => p.id)
    const twice = sortAgenda(sortAgenda(pautas)).map((p) => p.id)
    expect(twice).toEqual(once)
  })

  it('agendaSortKey compone fecha+hora con las pautas sin dato al final', () => {
    expect(agendaSortKey(pauta({ pauta_date: '2026-07-15', salida: '09:00' }))).toBe(
      '2026-07-15T09:00000',
    )
    const sinDato = agendaSortKey(pauta({ pauta_date: null, salida: null }))
    const conDato = agendaSortKey(pauta({ pauta_date: '2026-12-31', salida: '23:59' }))
    expect(sinDato > conDato).toBe(true)
  })
})

describe('briefComplete', () => {
  it('requiere cliente + enlace o descripción de piezas', () => {
    expect(briefComplete(pauta({ client_id: null, link: 'x' }))).toBe(false)
    expect(briefComplete(pauta({ client_id: 'c1', link: '', piezas_desc: '' }))).toBe(false)
    expect(briefComplete(pauta({ client_id: 'c1', link: 'https://drive.google.com/x' }))).toBe(true)
    expect(briefComplete(pauta({ client_id: 'c1', piezas_desc: '3 reels' }))).toBe(true)
  })
})

describe('pautaErrorMessage', () => {
  it('devuelve null si no hay error', () => {
    expect(pautaErrorMessage(null)).toBeNull()
  })

  it('traduce errores de RLS a un mensaje de permisos', () => {
    expect(
      pautaErrorMessage({ code: '42501', message: 'new row violates row-level security policy' }),
    ).toBe('No tienes permiso para editar esta pauta.')
    expect(pautaErrorMessage({ message: 'permission denied for row-level security' })).toBe(
      'No tienes permiso para editar esta pauta.',
    )
  })

  it('nunca muestra el texto crudo del motor (p. ej. "operator does not exist: uuid = text")', () => {
    const msg = pautaErrorMessage({
      code: '42883',
      message: 'operator does not exist: uuid = text',
    })
    expect(msg).not.toMatch(/operator does not exist/i)
    expect(msg).toBe(
      'No se pudo guardar el cambio. Vuelve a intentarlo; si sigue pasando, avisa a soporte.',
    )
  })
})

describe('aggregatePiezasByLine', () => {
  const lines = [
    { id: 'l1', name: 'Georgina' },
    { id: 'l2', name: 'Sabrina' },
  ]

  it('suma piezas solo de pautas realizadas, agrupadas por línea', () => {
    const pautas = [
      pauta({
        id: 'p1',
        line_id: 'l1',
        status: 'realizada',
        piezas_totales: 5,
        piezas_editadas: 4,
      }),
      pauta({
        id: 'p2',
        line_id: 'l1',
        status: 'realizada',
        piezas_totales: 3,
        piezas_editadas: 3,
      }),
      pauta({
        id: 'p3',
        line_id: 'l1',
        status: 'programada',
        piezas_totales: 10,
        piezas_editadas: 10,
      }),
      pauta({
        id: 'p4',
        line_id: 'l2',
        status: 'realizada',
        piezas_totales: 2,
        piezas_editadas: 1,
      }),
    ]
    const result = aggregatePiezasByLine(pautas, lines)
    expect(result).toContainEqual(
      expect.objectContaining({ lineId: 'l1', label: 'Georgina', totales: 8, editadas: 7 }),
    )
    expect(result).toContainEqual(
      expect.objectContaining({ lineId: 'l2', label: 'Sabrina', totales: 2, editadas: 1 }),
    )
  })

  it('sin desglose por formato (piezas_por_formato vacío), todo el total cae en porGrupo.sinDesglose', () => {
    const pautas = [
      pauta({
        id: 'p1',
        line_id: 'l1',
        status: 'realizada',
        piezas_totales: 5,
        piezas_editadas: 4,
      }),
    ]
    const [entry] = aggregatePiezasByLine(pautas, lines)
    expect(entry.porGrupo).toEqual({
      av: { totales: 0, editadas: 0 },
      foto: { totales: 0, editadas: 0 },
      sinDesglose: { totales: 5, editadas: 4 },
    })
  })

  it('con desglose por formato, reparte V/R en "av" y F en "foto", sin tocar totales/editadas', () => {
    const pautas = [
      pauta({
        id: 'p1',
        line_id: 'l1',
        status: 'realizada',
        formats: ['V', 'F'],
        piezas_por_formato: { V: { salieron: 3, editadas: 2 }, F: { salieron: 40, editadas: 32 } },
        piezas_totales: 43,
        piezas_editadas: 34,
      }),
    ]
    const [entry] = aggregatePiezasByLine(pautas, lines)
    expect(entry.totales).toBe(43)
    expect(entry.editadas).toBe(34)
    expect(entry.porGrupo).toEqual({
      av: { totales: 3, editadas: 2 },
      foto: { totales: 40, editadas: 32 },
      sinDesglose: { totales: 0, editadas: 0 },
    })
  })

  it('con generalLineId, las pautas sin línea suman a "Independientes"', () => {
    const pautas = [
      pauta({
        id: 'p-sin',
        line_id: null,
        status: 'realizada',
        piezas_totales: 6,
        piezas_editadas: 5,
      }),
    ]
    const withGeneral = [...lines, { id: 'l-gen', name: 'Independientes' }]
    expect(aggregatePiezasByLine(pautas, withGeneral, 'l-gen')).toContainEqual(
      expect.objectContaining({
        lineId: 'l-gen',
        label: 'Independientes',
        totales: 6,
        editadas: 5,
      }),
    )
    // Sin generalLineId se siguen ignorando, como antes.
    expect(aggregatePiezasByLine(pautas, lines)).toEqual([])
  })
})

describe('aggregateResourcePerformance', () => {
  const usersById = new Map([
    ['u1', { first_name: 'Diego', last_name: '' }],
    ['u2', { first_name: 'Nadia', last_name: '' }],
  ])

  it('sin reparto de grabación (legacy), atribuye el total completo a cada recurso y lo marca como estimado', () => {
    const pautas = [
      pauta({
        status: 'realizada',
        recurso_ids: ['u1'],
        edita_user_id: 'u2',
        piezas_totales: 5,
        piezas_editadas: 5,
      }),
      pauta({
        status: 'realizada',
        recurso_ids: ['u1'],
        edita_user_id: 'u2',
        piezas_totales: 6,
        piezas_editadas: 5,
      }),
    ]
    const result = aggregateResourcePerformance(pautas, usersById)
    expect(result).toContainEqual(
      expect.objectContaining({
        name: 'Diego',
        grabaSinDesglose: 11,
        grabaEstimado: true,
        graba: 11,
        edita: 0,
      }),
    )
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Nadia', editaOtro: 10, graba: 0, edita: 10 }),
    )
  })

  it('con reparto por formato, cada recurso suma EXACTAMENTE lo repartido (nunca el total completo)', () => {
    const pautas = [
      pauta({
        status: 'realizada',
        recurso_ids: ['u1', 'u2'],
        formats: ['V'],
        piezas_por_formato: { V: { salieron: 10, editadas: 0 } },
        grabacion_por_formato: { V: { u1: 6, u2: 4 } },
        piezas_totales: 10,
      }),
    ]
    const result = aggregateResourcePerformance(pautas, usersById)
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Diego', grabaAv: 6, grabaEstimado: false, graba: 6 }),
    )
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Nadia', grabaAv: 4, grabaEstimado: false, graba: 4 }),
    )
  })

  it('reasignar recurso_ids retroactivamente en una pauta vieja se refleja de inmediato (no depende de un snapshot cacheado)', () => {
    // Caso real: se agrega a alguien como grabadora de pautas de meses anteriores después
    // de que ya se marcaron 'realizada'. El agregado lee recurso_ids de cada pauta tal
    // cual llega en el array — sin caché — así que el nuevo recurso debe sumar de una vez,
    // sin depender de qué mes esté visible en la UI (eso es responsabilidad del caller).
    const pautaVieja = pauta({
      status: 'realizada',
      recurso_ids: ['u1'],
      piezas_totales: 8,
    })
    const antes = aggregateResourcePerformance([pautaVieja], usersById)
    expect(antes.find((r) => r.name === 'Nadia')).toBeUndefined()

    const reasignada = { ...pautaVieja, recurso_ids: ['u1', 'u2'] }
    const despues = aggregateResourcePerformance([reasignada], usersById)
    expect(despues).toContainEqual(
      expect.objectContaining({ name: 'Nadia', grabaSinDesglose: 8, graba: 8 }),
    )
  })

  it('ignora pautas que no están realizadas', () => {
    const pautas = [pauta({ status: 'programada', recurso_ids: ['u1'], piezas_totales: 5 })]
    expect(aggregateResourcePerformance(pautas, usersById)).toEqual([])
  })

  it('sin reparto por persona pero con desglose por formato ("Salieron" cargado), estima video/foto en vez de un total ciego', () => {
    const pautas = [
      pauta({
        status: 'realizada',
        recurso_ids: ['u1'],
        formats: ['V', 'F'],
        piezas_por_formato: { V: { salieron: 3, editadas: 0 }, F: { salieron: 40, editadas: 0 } },
        piezas_totales: 43,
      }),
    ]
    const result = aggregateResourcePerformance(pautas, usersById)
    expect(result).toContainEqual(
      expect.objectContaining({
        name: 'Diego',
        grabaAv: 3,
        grabaFoto: 40,
        grabaSinDesglose: 0,
        grabaEstimado: true,
        graba: 43,
      }),
    )
  })

  it('con piezas en el checklist, atribuye la edición pieza por pieza a cada editor real (no al edita_user_id legacy)', () => {
    const pautas = [
      pauta({
        id: 'p1',
        status: 'realizada',
        recurso_ids: ['u1'],
        edita_user_id: 'u2',
        piezas_totales: 3,
      }),
    ]
    const piezasByPauta = new Map([
      [
        'p1',
        [
          { editor_user_id: 'u1', status: 'listo' },
          { editor_user_id: 'u2', status: 'listo' },
          { editor_user_id: 'u2', status: 'pendiente' },
        ],
      ],
    ])
    const result = aggregateResourcePerformance(pautas, usersById, piezasByPauta)
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Diego', editaOtro: 1, edita: 1 }),
    )
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Nadia', editaOtro: 1, edita: 1 }),
    )
  })

  it('rutea la edición por el formato de la pieza (video/reel vs foto)', () => {
    const pautas = [
      pauta({ id: 'p1', status: 'realizada', formats: ['V', 'F'], piezas_totales: 2 }),
    ]
    const piezasByPauta = new Map([
      [
        'p1',
        [
          { editor_user_id: 'u1', status: 'listo', formato: 'V' },
          { editor_user_id: 'u1', status: 'listo', formato: 'F' },
        ],
      ],
    ])
    const result = aggregateResourcePerformance(pautas, usersById, piezasByPauta)
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Diego', editaAv: 1, editaFoto: 1, edita: 2 }),
    )
  })

  it('pieza sin formato en pauta de un único formato activo se imputa a ese grupo', () => {
    const pautas = [pauta({ id: 'p1', status: 'realizada', formats: ['R'], piezas_totales: 1 })]
    const piezasByPauta = new Map([
      ['p1', [{ editor_user_id: 'u1', status: 'listo', formato: null }]],
    ])
    const result = aggregateResourcePerformance(pautas, usersById, piezasByPauta)
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Diego', editaAv: 1, editaOtro: 0 }),
    )
  })

  it('un lote de fotos aporta sus unidades `listas`, no 1 por fila', () => {
    const pautas = [
      pauta({
        id: 'p1',
        status: 'realizada',
        recurso_ids: ['u1'],
        piezas_totales: 50,
      }),
    ]
    const piezasByPauta = new Map([
      [
        'p1',
        [
          {
            editor_user_id: 'u2',
            es_lote: true,
            cantidad: 50,
            listas: 32,
            status: 'en_edicion',
            formato: 'F',
          },
        ],
      ],
    ])
    const result = aggregateResourcePerformance(pautas, usersById, piezasByPauta)
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Nadia', editaFoto: 32, edita: 32 }),
    )
  })

  it('pautas sin piezas en el checklist caen al camino legacy (edita_user_id/piezas_editadas)', () => {
    const pautas = [
      pauta({
        id: 'p1',
        status: 'realizada',
        recurso_ids: ['u1'],
        edita_user_id: 'u2',
        piezas_totales: 5,
        piezas_editadas: 5,
      }),
    ]
    const result = aggregateResourcePerformance(pautas, usersById, new Map())
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Nadia', editaOtro: 5, edita: 5 }),
    )
  })

  it('dos recursos homónimos no se fusionan (se agrupa por id, no por nombre)', () => {
    const dupUsersById = new Map([
      ['u1', { first_name: 'Diego', last_name: '' }],
      ['u3', { first_name: 'Diego', last_name: '' }],
    ])
    const pautas = [
      pauta({
        id: 'p1',
        status: 'realizada',
        formats: ['V'],
        piezas_por_formato: { V: { salieron: 5, editadas: 0 } },
        grabacion_por_formato: { V: { u1: 2, u3: 3 } },
        piezas_totales: 5,
      }),
    ]
    const result = aggregateResourcePerformance(pautas, dupUsersById)
    expect(result.filter((r) => r.name === 'Diego')).toHaveLength(2)
    expect(result).toContainEqual(expect.objectContaining({ id: 'u1', grabaAv: 2 }))
    expect(result).toContainEqual(expect.objectContaining({ id: 'u3', grabaAv: 3 }))
  })

  it('piezas canceladas no aportan a edición', () => {
    const pautas = [pauta({ id: 'p1', status: 'realizada', formats: ['V'], piezas_totales: 1 })]
    const piezasByPauta = new Map([
      ['p1', [{ editor_user_id: 'u1', status: 'cancelado', formato: 'V' }]],
    ])
    const result = aggregateResourcePerformance(pautas, usersById, piezasByPauta)
    expect(result).toEqual([])
  })

  it('suma las piezas entregadas de un CNP de audiovisual al recurso asignado, separadas en editaCnp', () => {
    const cnpAv = [
      { id: 'c1', is_audiovisual: true, assignee_id: 'u1', status: 'Terminado', pieces: [] },
    ]
    const result = aggregateResourcePerformance([], usersById, new Map(), cnpAv)
    expect(result).toContainEqual(expect.objectContaining({ id: 'u1', editaCnp: 1, edita: 1 }))
  })

  it('un CNP de audiovisual no cerrado solo suma las piezas marcadas done', () => {
    const cnpAv = [
      {
        id: 'c1',
        is_audiovisual: true,
        assignee_id: 'u1',
        status: 'En proceso',
        pieces: [
          { id: 'p1', label: 'Pieza 1', done: true },
          { id: 'p2', label: 'Pieza 2', done: false },
        ],
      },
    ]
    const result = aggregateResourcePerformance([], usersById, new Map(), cnpAv)
    expect(result).toContainEqual(expect.objectContaining({ id: 'u1', editaCnp: 1, edita: 1 }))
  })

  it('las piezas de CNP se suman al total del recurso junto con las de sus pautas, sin mezclar los buckets', () => {
    const pautas = [pauta({ id: 'p1', status: 'realizada', formats: ['V'], piezas_totales: 1 })]
    const piezasByPauta = new Map([
      ['p1', [{ editor_user_id: 'u1', status: 'listo', formato: 'V' }]],
    ])
    const cnpAv = [
      { id: 'c1', is_audiovisual: true, assignee_id: 'u1', status: 'Terminado', pieces: [] },
    ]
    const result = aggregateResourcePerformance(pautas, usersById, piezasByPauta, cnpAv)
    expect(result).toContainEqual(
      expect.objectContaining({ id: 'u1', editaAv: 1, editaCnp: 1, edita: 2 }),
    )
  })

  it('un CNP sin assignee_id no aporta a ningún recurso', () => {
    const cnpAv = [{ id: 'c1', is_audiovisual: true, assignee_id: null, status: 'Terminado' }]
    const result = aggregateResourcePerformance([], usersById, new Map(), cnpAv)
    expect(result).toEqual([])
  })
})

describe('piezaUnidades / piezaListas', () => {
  it('una pieza normal siempre vale 1 unidad, lista solo si status="listo"', () => {
    expect(piezaUnidades({ status: 'pendiente' })).toBe(1)
    expect(piezaListas({ status: 'listo' })).toBe(1)
    expect(piezaListas({ status: 'en_edicion' })).toBe(0)
  })

  it('un lote vale `cantidad` unidades y `listas` de ellas terminadas', () => {
    const lote = { es_lote: true, cantidad: 50, listas: 32 }
    expect(piezaUnidades(lote)).toBe(50)
    expect(piezaListas(lote)).toBe(32)
  })
})

describe('piezasProgress', () => {
  it('cuenta listas sobre el total de piezas activas (excluye canceladas)', () => {
    const piezas = [
      { status: 'listo' },
      { status: 'listo' },
      { status: 'pendiente' },
      { status: 'cancelado' },
    ]
    expect(piezasProgress(piezas)).toEqual({ total: 3, listas: 2, canceladas: 1, pct: 67 })
  })

  it('sin piezas, devuelve todo en cero', () => {
    expect(piezasProgress([])).toEqual({ total: 0, listas: 0, canceladas: 0, pct: 0 })
  })

  it('un lote de 50 fotos con 32 listas cuenta como 50/32, no como 1 fila', () => {
    const piezas = [
      { status: 'pendiente' },
      { es_lote: true, cantidad: 50, listas: 32, status: 'en_edicion' },
    ]
    expect(piezasProgress(piezas)).toEqual({ total: 51, listas: 32, canceladas: 0, pct: 63 })
  })
})

describe('piezasUnidadesActivas', () => {
  it('suma unidades ignorando las canceladas', () => {
    const piezas = [{ status: 'pendiente' }, { status: 'listo' }, { status: 'cancelado' }]
    expect(piezasUnidadesActivas(piezas)).toBe(2)
  })

  it('un lote cuenta por su cantidad', () => {
    const piezas = [
      { status: 'pendiente' },
      { es_lote: true, cantidad: 50, listas: 32, status: 'en_edicion' },
    ]
    expect(piezasUnidadesActivas(piezas)).toBe(51)
  })

  it('lista vacía o undefined devuelve 0', () => {
    expect(piezasUnidadesActivas([])).toBe(0)
    expect(piezasUnidadesActivas(undefined)).toBe(0)
  })
})

describe('piezasByEditor', () => {
  it('agrupa por editor_user_id ordenando por position dentro de cada grupo', () => {
    const piezas = [
      { id: 'b', editor_user_id: 'u1', position: 1 },
      { id: 'a', editor_user_id: 'u1', position: 0 },
      { id: 'c', editor_user_id: 'u2', position: 0 },
    ]
    const grouped = piezasByEditor(piezas)
    expect([...grouped.keys()]).toEqual(['u1', 'u2'])
    expect(grouped.get('u1').map((p) => p.id)).toEqual(['a', 'b'])
  })

  it('agrupa piezas sin editor bajo la clave null', () => {
    const piezas = [{ id: 'a', editor_user_id: null, position: 0 }]
    const grouped = piezasByEditor(piezas)
    expect(grouped.get(null).map((p) => p.id)).toEqual(['a'])
  })
})

describe('editorNames', () => {
  const usersById = new Map([
    ['u1', { first_name: 'Lizdania', last_name: 'Pérez' }],
    ['u2', { first_name: 'Georgina', last_name: 'Ríos' }],
    [
      'ext:r1',
      externalAsUser({ id: 'r1', full_name: 'Alan Puentes', roles: ['edicion'], deleted_at: null }),
    ],
  ])

  it('resuelve nombres únicos de editores, empleados y externos', () => {
    const piezas = [
      { editor_user_id: 'u1', position: 0 },
      { editor_user_id: 'ext:r1', position: 1 },
      { editor_user_id: 'u1', position: 2 },
    ]
    expect(editorNames(piezas, usersById)).toEqual(['Lizdania Pérez', 'Alan Puentes'])
  })

  it('ignora piezas sin editor asignado', () => {
    const piezas = [{ editor_user_id: null, position: 0 }]
    expect(editorNames(piezas, usersById)).toEqual([])
  })

  it('sin piezas → array vacío', () => {
    expect(editorNames([], usersById)).toEqual([])
  })
})

describe('piezasPorFormato', () => {
  it('objeto vacío si la pauta no tiene formatos marcados', () => {
    expect(piezasPorFormato(pauta({ formats: [] }))).toEqual({})
  })

  it('acota al orden fijo V/R/F, completando con ceros los formatos sin conteo', () => {
    const p = pauta({ formats: ['R', 'F'] })
    expect(piezasPorFormato(p)).toEqual({
      R: { salieron: 0, editadas: 0 },
      F: { salieron: 0, editadas: 0 },
    })
  })

  it('ignora en el resultado un formato con conteo pero ya desmarcado en la pauta', () => {
    const p = pauta({
      formats: ['R'],
      piezas_por_formato: { R: { salieron: 3, editadas: 2 }, F: { salieron: 5, editadas: 5 } },
    })
    expect(piezasPorFormato(p)).toEqual({ R: { salieron: 3, editadas: 2 } })
  })

  it('respeta el orden V/R/F sin importar el orden de formats', () => {
    const p = pauta({
      formats: ['F', 'V'],
      piezas_por_formato: { F: { salieron: 1, editadas: 1 }, V: { salieron: 2, editadas: 0 } },
    })
    expect(Object.keys(piezasPorFormato(p))).toEqual(['V', 'F'])
  })
})

describe('setPiezaFormatoCount', () => {
  it('actualiza solo el campo editado, preservando el resto del formato', () => {
    const p = pauta({ formats: ['R'], piezas_por_formato: { R: { salieron: 3, editadas: 2 } } })
    expect(setPiezaFormatoCount(p, 'R', 'editadas', 3)).toEqual({ R: { salieron: 3, editadas: 3 } })
  })

  it('clampea valores negativos o no numéricos a 0', () => {
    const p = pauta({ formats: ['F'] })
    expect(setPiezaFormatoCount(p, 'F', 'salieron', -5)).toEqual({
      F: { salieron: 0, editadas: 0 },
    })
    expect(setPiezaFormatoCount(p, 'F', 'salieron', 'abc')).toEqual({
      F: { salieron: 0, editadas: 0 },
    })
  })

  it('poda formatos desmarcados: el conteo de un formato quitado de la pauta no sobrevive', () => {
    const p = pauta({
      formats: ['R'],
      piezas_por_formato: { R: { salieron: 1, editadas: 0 }, F: { salieron: 5, editadas: 5 } },
    })
    expect(setPiezaFormatoCount(p, 'R', 'salieron', 2)).toEqual({ R: { salieron: 2, editadas: 0 } })
  })
})

describe('sumPiezasPorFormato', () => {
  it('suma salieron/editadas de todos los formatos', () => {
    expect(
      sumPiezasPorFormato({ R: { salieron: 3, editadas: 2 }, F: { salieron: 5, editadas: 5 } }),
    ).toEqual({ salieron: 8, editadas: 7 })
  })

  it('objeto vacío → 0/0', () => {
    expect(sumPiezasPorFormato({})).toEqual({ salieron: 0, editadas: 0 })
  })
})

describe('formatoBreakdownLabel', () => {
  it('formatea "Formato salieron/editadas" separado por ·, en orden V/R/F', () => {
    const p = pauta({
      formats: ['F', 'R'],
      piezas_por_formato: { R: { salieron: 3, editadas: 2 }, F: { salieron: 5, editadas: 5 } },
    })
    expect(formatoBreakdownLabel(p)).toBe('Reel 3/2 · Foto 5/5')
  })

  it('pauta sin desglose por formato → cadena vacía', () => {
    expect(formatoBreakdownLabel(pauta({ formats: [] }))).toBe('')
  })
})

describe('sumPiezasForLine', () => {
  it('suma piezas totales y editadas solo de pautas realizadas', () => {
    const pautas = [
      pauta({ status: 'realizada', piezas_totales: 5, piezas_editadas: 4 }),
      pauta({ status: 'realizada', piezas_totales: 3, piezas_editadas: 2 }),
      pauta({ status: 'programada', piezas_totales: 100, piezas_editadas: 100 }),
    ]
    expect(sumPiezasForLine(pautas)).toEqual({ piezas: 8, editadas: 6 })
  })

  it('sin pautas realizadas → ceros', () => {
    expect(sumPiezasForLine([pauta({ status: 'solicitada' })])).toEqual({ piezas: 0, editadas: 0 })
  })
})

describe('sumPiezasVideoForLine', () => {
  it('con desglose por formato, suma solo Video/Reel (V/R) e ignora Foto (F)', () => {
    const p = pauta({
      status: 'realizada',
      formats: ['V', 'R', 'F'],
      piezas_por_formato: {
        V: { salieron: 2, editadas: 1 },
        R: { salieron: 3, editadas: 2 },
        F: { salieron: 5, editadas: 5 },
      },
    })
    expect(sumPiezasVideoForLine([p])).toEqual({ piezas: 5, editadas: 3 })
  })

  it('pauta legacy (sin desglose) de solo video → cuenta entera', () => {
    const p = pauta({
      status: 'realizada',
      formats: ['V'],
      piezas_totales: 4,
      piezas_editadas: 3,
    })
    expect(sumPiezasVideoForLine([p])).toEqual({ piezas: 4, editadas: 3 })
  })

  it('pauta legacy mixta (video + foto, sin desglose) → no aporta', () => {
    const p = pauta({
      status: 'realizada',
      formats: ['V', 'F'],
      piezas_totales: 10,
      piezas_editadas: 8,
    })
    expect(sumPiezasVideoForLine([p])).toEqual({ piezas: 0, editadas: 0 })
  })

  it('pauta legacy solo foto (sin desglose) → no aporta', () => {
    const p = pauta({
      status: 'realizada',
      formats: ['F'],
      piezas_totales: 6,
      piezas_editadas: 6,
    })
    expect(sumPiezasVideoForLine([p])).toEqual({ piezas: 0, editadas: 0 })
  })

  it('pauta sin formats → no aporta', () => {
    const p = pauta({ status: 'realizada', formats: [], piezas_totales: 6, piezas_editadas: 6 })
    expect(sumPiezasVideoForLine([p])).toEqual({ piezas: 0, editadas: 0 })
  })

  it('ignora pautas no realizadas', () => {
    const p = pauta({
      status: 'programada',
      formats: ['V'],
      piezas_totales: 100,
      piezas_editadas: 100,
    })
    expect(sumPiezasVideoForLine([p])).toEqual({ piezas: 0, editadas: 0 })
  })

  it('pauta legacy con AMBOS V y R (sin desglose) sigue contando entera en el total', () => {
    const p = pauta({
      status: 'realizada',
      formats: ['V', 'R'],
      piezas_totales: 7,
      piezas_editadas: 5,
    })
    expect(sumPiezasVideoForLine([p])).toEqual({ piezas: 7, editadas: 5 })
  })
})

describe('sumPiezasVideoBreakdownForLine', () => {
  it('con desglose por formato, reparte V en video4k y R en reel', () => {
    const p = pauta({
      status: 'realizada',
      formats: ['V', 'R', 'F'],
      piezas_por_formato: {
        V: { salieron: 2, editadas: 1 },
        R: { salieron: 3, editadas: 2 },
        F: { salieron: 5, editadas: 5 },
      },
    })
    expect(sumPiezasVideoBreakdownForLine([p])).toEqual({
      video4k: { piezas: 2, editadas: 1 },
      reel: { piezas: 3, editadas: 2 },
      sinDesglose: { piezas: 0, editadas: 0 },
    })
  })

  it('pauta legacy de solo Video (V) → va entera a video4k', () => {
    const p = pauta({ status: 'realizada', formats: ['V'], piezas_totales: 4, piezas_editadas: 3 })
    expect(sumPiezasVideoBreakdownForLine([p])).toEqual({
      video4k: { piezas: 4, editadas: 3 },
      reel: { piezas: 0, editadas: 0 },
      sinDesglose: { piezas: 0, editadas: 0 },
    })
  })

  it('pauta legacy de solo Reel (R) → va entera a reel', () => {
    const p = pauta({ status: 'realizada', formats: ['R'], piezas_totales: 6, piezas_editadas: 4 })
    expect(sumPiezasVideoBreakdownForLine([p])).toEqual({
      video4k: { piezas: 0, editadas: 0 },
      reel: { piezas: 6, editadas: 4 },
      sinDesglose: { piezas: 0, editadas: 0 },
    })
  })

  it('pauta legacy con AMBOS V y R (sin desglose) → no se puede repartir, va a sinDesglose', () => {
    const p = pauta({
      status: 'realizada',
      formats: ['V', 'R'],
      piezas_totales: 7,
      piezas_editadas: 5,
    })
    expect(sumPiezasVideoBreakdownForLine([p])).toEqual({
      video4k: { piezas: 0, editadas: 0 },
      reel: { piezas: 0, editadas: 0 },
      sinDesglose: { piezas: 7, editadas: 5 },
    })
  })

  it('pauta legacy mixta (video + foto, sin desglose) → no aporta a ningún grupo', () => {
    const p = pauta({
      status: 'realizada',
      formats: ['V', 'F'],
      piezas_totales: 10,
      piezas_editadas: 8,
    })
    expect(sumPiezasVideoBreakdownForLine([p])).toEqual({
      video4k: { piezas: 0, editadas: 0 },
      reel: { piezas: 0, editadas: 0 },
      sinDesglose: { piezas: 0, editadas: 0 },
    })
  })

  it('el total de sumPiezasVideoForLine siempre es la suma de los 3 grupos del desglose', () => {
    const pautas = [
      pauta({
        id: 'p1',
        status: 'realizada',
        formats: ['V', 'R'],
        piezas_por_formato: { V: { salieron: 2, editadas: 1 }, R: { salieron: 1, editadas: 1 } },
      }),
      pauta({
        id: 'p2',
        status: 'realizada',
        formats: ['V'],
        piezas_totales: 3,
        piezas_editadas: 2,
      }),
      pauta({
        id: 'p3',
        status: 'realizada',
        formats: ['V', 'R'],
        piezas_totales: 5,
        piezas_editadas: 4,
      }),
    ]
    const breakdown = sumPiezasVideoBreakdownForLine(pautas)
    const total = sumPiezasVideoForLine(pautas)
    expect(total).toEqual({
      piezas: breakdown.video4k.piezas + breakdown.reel.piezas + breakdown.sinDesglose.piezas,
      editadas:
        breakdown.video4k.editadas + breakdown.reel.editadas + breakdown.sinDesglose.editadas,
    })
  })
})

describe('generateAgendaText', () => {
  const lines = [
    { id: 'l1', name: 'Georgina' },
    { id: 'l2', name: 'Sabrina' },
  ]
  const usersById = new Map([['u1', { first_name: 'Lizdania', last_name: '' }]])

  it('agrupa las pautas programadas por fecha e incluye el resumen por línea', () => {
    const pautas = [
      pauta({
        id: 'p1',
        line_id: 'l1',
        status: 'programada',
        client_name: 'Turbo Pre',
        pauta_date: '2026-07-17',
        salida: '09:00:00',
        formats: ['V'],
        recurso_ids: ['u1'],
      }),
    ]
    const text = generateAgendaText(pautas, lines, usersById, TODAY)
    expect(text).toContain('TURBO PRE')
    expect(text).toContain('LIZDANIA')
    expect(text).toContain('GEORGINA: 1')
    expect(text).toContain('SABRINA: 0')
    expect(text).toContain('TOTAL DE PAUTAS: 1')
  })

  it('muestra salida y hora de pauta (columna llegada) con esos nombres', () => {
    const pautas = [
      pauta({
        id: 'p1',
        line_id: 'l1',
        status: 'programada',
        client_name: 'Turbo Pre',
        pauta_date: '2026-07-17',
        salida: '08:00:00',
        llegada: '09:00:00',
        formats: ['V'],
        recurso_ids: ['u1'],
      }),
    ]
    const text = generateAgendaText(pautas, lines, usersById, TODAY)
    expect(text).toContain('SALIDA: 08:00 A.M. / PAUTA: 09:00 A.M.')
    expect(text).not.toContain('LLEGADA')
  })

  it('lista las pautas sin fecha en la sección "por agendar"', () => {
    const pautas = [
      pauta({ id: 'p1', line_id: 'l1', status: 'programada', client_name: 'Agrolago' }),
    ]
    const text = generateAgendaText(pautas, lines, usersById, TODAY)
    expect(text).toContain('POR AGENDAR')
    expect(text).toContain('AGROLAGO')
  })

  it('sin pautas programadas con fecha, deja la nota correspondiente', () => {
    const text = generateAgendaText([], lines, usersById)
    expect(text).toContain('Sin pautas agendadas con fecha')
  })

  it('omite los días con fecha ya pasada respecto a "today"', () => {
    const pautas = [
      pauta({
        id: 'p1',
        line_id: 'l1',
        status: 'programada',
        client_name: 'Ya Pasó',
        pauta_date: '2026-07-10', // antes de TODAY (15 jul 2026)
      }),
      pauta({
        id: 'p2',
        line_id: 'l1',
        status: 'programada',
        client_name: 'Por Venir',
        pauta_date: '2026-07-17',
      }),
    ]
    const text = generateAgendaText(pautas, lines, usersById, TODAY)
    expect(text).not.toContain('YA PASÓ')
    expect(text).toContain('POR VENIR')
    expect(text).toContain('GEORGINA: 1')
  })

  it('el día de hoy (today) no se considera pasado', () => {
    const pautas = [
      pauta({
        id: 'p1',
        line_id: 'l1',
        status: 'programada',
        client_name: 'Hoy Mismo',
        pauta_date: '2026-07-15', // == TODAY
      }),
    ]
    const text = generateAgendaText(pautas, lines, usersById, TODAY)
    expect(text).toContain('HOY MISMO')
  })
})

describe('generateDayAgendaText', () => {
  const usersById = new Map([['u1', { first_name: 'Lizdania', last_name: '' }]])

  it('lista solo las pautas programadas de la fecha exacta', () => {
    const pautas = [
      pauta({
        id: 'p1',
        status: 'programada',
        client_name: 'Cliente Del Día',
        pauta_date: '2026-07-17',
        salida: '09:00:00',
      }),
      pauta({
        id: 'p2',
        status: 'programada',
        client_name: 'Otro Día',
        pauta_date: '2026-07-18',
      }),
      pauta({
        id: 'p3',
        status: 'solicitada',
        client_name: 'Sin Confirmar',
        pauta_date: '2026-07-17',
      }),
    ]
    const text = generateDayAgendaText('2026-07-17', pautas, usersById)
    expect(text).toContain('CLIENTE DEL DÍA')
    expect(text).not.toContain('OTRO DÍA')
    expect(text).not.toContain('SIN CONFIRMAR')
    expect(text).toContain('TOTAL DE PAUTAS: 1')
  })

  it('sin pautas ese día, deja la nota correspondiente', () => {
    const text = generateDayAgendaText('2026-07-17', [], usersById)
    expect(text).toContain('Sin pautas agendadas este día')
  })
})

describe('isExternalId', () => {
  it('reconoce un id de recurso externo por su prefijo', () => {
    expect(isExternalId('ext:abc-123')).toBe(true)
  })

  it('no confunde un user_id real de empleado con uno externo', () => {
    expect(isExternalId('abc-123')).toBe(false)
    expect(isExternalId(null)).toBe(false)
    expect(isExternalId(undefined)).toBe(false)
  })
})

describe('externalAsUser', () => {
  it('da forma de pseudo-usuario prefijando el id y partiendo el nombre en first/last', () => {
    const u = externalAsUser({
      id: 'abc-123',
      full_name: 'Alan Puentes',
      roles: ['grabacion'],
      deleted_at: null,
    })
    expect(u).toEqual({
      user_id: 'ext:abc-123',
      first_name: 'Alan',
      last_name: 'Puentes',
      avatar_url: null,
      is_external: true,
      roles: ['grabacion'],
      deleted_at: null,
    })
  })

  it('con un nombre de un solo token, deja last_name vacío', () => {
    const u = externalAsUser({ id: 'x', full_name: 'Madonna', roles: [] })
    expect(u.first_name).toBe('Madonna')
    expect(u.last_name).toBe('')
  })
})

describe('externalUsersForRole', () => {
  const resources = [
    { id: 'r1', full_name: 'Alan Puentes', roles: ['grabacion'], deleted_at: null },
    { id: 'r2', full_name: 'Jeremy Gando', roles: ['grabacion', 'edicion'], deleted_at: null },
    { id: 'r3', full_name: 'David Martinez', roles: ['ads'], deleted_at: null },
    {
      id: 'r4',
      full_name: 'Archivado',
      roles: ['grabacion'],
      deleted_at: '2026-01-01T00:00:00Z',
    },
  ]

  it('filtra por rol: solo grabación entra al picker de recursos', () => {
    const result = externalUsersForRole(resources, 'grabacion')
    expect(result.map((u) => u.user_id)).toEqual(['ext:r1', 'ext:r2'])
  })

  it('filtra por rol: solo edición entra al picker de editores', () => {
    const result = externalUsersForRole(resources, 'edicion')
    expect(result.map((u) => u.user_id)).toEqual(['ext:r2'])
  })

  it('un recurso solo-ads no aparece en el picker de recursos ni en el de editores', () => {
    expect(externalUsersForRole(resources, 'grabacion')).not.toContainEqual(
      expect.objectContaining({ user_id: 'ext:r3' }),
    )
    expect(externalUsersForRole(resources, 'edicion')).not.toContainEqual(
      expect.objectContaining({ user_id: 'ext:r3' }),
    )
  })

  it('excluye recursos archivados (deleted_at)', () => {
    const result = externalUsersForRole(resources, 'grabacion')
    expect(result.map((u) => u.user_id)).not.toContain('ext:r4')
  })
})

describe('recursos externos integrados en los helpers de resolución existentes', () => {
  const usersById = new Map([
    ['u1', { first_name: 'Diego', last_name: '' }],
    [
      'ext:r1',
      externalAsUser({
        id: 'r1',
        full_name: 'Alan Puentes',
        roles: ['grabacion'],
        deleted_at: null,
      }),
    ],
  ])

  it('resourceNames resuelve un recurso externo igual que un empleado', () => {
    const p = pauta({ recurso_ids: ['u1', 'ext:r1'] })
    expect(resourceNames(p, usersById)).toEqual(['Diego', 'Alan Puentes'])
  })

  it('piezasByEditor agrupa piezas cuyo editor es un recurso externo', () => {
    const piezas = [
      { editor_user_id: 'ext:r1', position: 0 },
      { editor_user_id: 'u1', position: 1 },
    ]
    const grouped = piezasByEditor(piezas)
    expect([...grouped.keys()]).toEqual(['ext:r1', 'u1'])
  })

  it('aggregateResourcePerformance suma piezas de un editor externo por su nombre resuelto', () => {
    const pautas = [pauta({ status: 'realizada', recurso_ids: ['u1'], piezas_totales: 4 })]
    const piezasByPauta = new Map([['p1', [{ editor_user_id: 'ext:r1', status: 'listo' }]]])
    const result = aggregateResourcePerformance(pautas, usersById, piezasByPauta)
    expect(result).toContainEqual(
      expect.objectContaining({ name: 'Alan Puentes', editaOtro: 1, edita: 1 }),
    )
  })
})

describe('timeRangesOverlap', () => {
  it('solapa cuando los rangos se cruzan', () => {
    expect(timeRangesOverlap('09:00', '11:00', '10:00', '12:00')).toBe(true)
  })

  it('no solapa cuando son adyacentes (semiabierto [inicio, fin))', () => {
    expect(timeRangesOverlap('09:00', '11:00', '11:00', '13:00')).toBe(false)
  })

  it('solapa cuando un rango contiene al otro', () => {
    expect(timeRangesOverlap('09:00', '13:00', '10:00', '11:00')).toBe(true)
  })

  it('no solapa cuando no se cruzan en absoluto', () => {
    expect(timeRangesOverlap('09:00', '10:00', '11:00', '12:00')).toBe(false)
  })

  it('sin horas en ninguno de los dos lados no se puede afirmar solapamiento', () => {
    expect(timeRangesOverlap(null, null, null, null)).toBe(false)
    expect(timeRangesOverlap(undefined, undefined, '09:00', '10:00')).toBe(false)
  })

  it('un rango solo con salida (instante) solapa si cae dentro del otro rango', () => {
    expect(timeRangesOverlap('10:30', null, '10:00', '12:00')).toBe(true)
    expect(timeRangesOverlap('12:00', null, '10:00', '12:00')).toBe(false) // fin exclusivo
    expect(timeRangesOverlap('13:00', null, '10:00', '12:00')).toBe(false)
  })

  it('dos instantes solo solapan si son exactamente iguales', () => {
    expect(timeRangesOverlap('10:00', null, '10:00', null)).toBe(true)
    expect(timeRangesOverlap('10:00', null, '10:05', null)).toBe(false)
  })
})

describe('assumedEnd', () => {
  it('suma la ventana asumida a la hora de salida', () => {
    expect(assumedEnd('13:00')).toBe('16:00')
    expect(assumedEnd('09:30')).toBe('12:30')
  })

  it('acepta el formato time de Postgres (HH:MM:SS)', () => {
    expect(assumedEnd('13:00:00')).toBe('16:00')
  })

  it('topa al final del día en vez de derramarse al siguiente', () => {
    expect(assumedEnd('22:00')).toBe('24:00')
    expect(assumedEnd('23:45')).toBe('24:00')
  })

  it('sin salida no hay fin que asumir', () => {
    expect(assumedEnd(null)).toBe(null)
    expect(assumedEnd(undefined)).toBe(null)
    expect(assumedEnd('')).toBe(null)
  })
})

describe('resourceConflicts', () => {
  const usersById = new Map([
    ['r1', { first_name: 'Nadia', last_name: 'Torres' }],
    ['ext:r2', { first_name: 'Alan', last_name: 'Puentes' }],
  ])

  it('sin conflicto: no hay bloqueos ni avisos', () => {
    const candidate = { recurso_ids: ['r1'], salida: '09:00', llegada: '11:00' }
    const sameDay = [
      { id: 'p2', recurso_ids: ['r1'], salida: '12:00', llegada: '13:00', client_name: 'B' },
    ]
    const result = resourceConflicts(candidate, sameDay, usersById)
    expect(result.blocking).toEqual([])
    expect(result.warnings).toEqual([])
  })

  it('bloquea cuando el recurso ya está en una pauta del día con horario solapado', () => {
    const candidate = { recurso_ids: ['r1'], salida: '09:00', llegada: '11:00' }
    const clashing = {
      id: 'p2',
      recurso_ids: ['r1'],
      salida: '10:00',
      llegada: '12:00',
      client_name: 'B',
    }
    const result = resourceConflicts(candidate, [clashing], usersById)
    expect(result.blocking).toEqual([{ resourceId: 'r1', name: 'Nadia Torres', pauta: clashing }])
  })

  it('avisa cuando el recurso llega al límite diario y no bloquea', () => {
    const candidate = { recurso_ids: ['r1'], salida: null, llegada: null }
    const sameDay = [
      { id: 'p2', recurso_ids: ['r1'], salida: null, llegada: null, client_name: 'B' },
      { id: 'p3', recurso_ids: ['r1'], salida: null, llegada: null, client_name: 'C' },
    ]
    const result = resourceConflicts(candidate, sameDay, usersById)
    expect(result.blocking).toEqual([])
    expect(result.warnings).toEqual([
      { kind: 'daily_limit', resourceId: 'r1', name: 'Nadia Torres', count: RESOURCE_DAILY_LIMIT },
    ])
  })

  it('no repite el aviso si el recurso ya tenía el límite y no cambió (previousRecursoIds)', () => {
    const candidate = { recurso_ids: ['r1'], salida: null, llegada: null }
    const sameDay = [
      { id: 'p2', recurso_ids: ['r1'], salida: null, llegada: null, client_name: 'B' },
      { id: 'p3', recurso_ids: ['r1'], salida: null, llegada: null, client_name: 'C' },
    ]
    const result = resourceConflicts(candidate, sameDay, usersById, ['r1'])
    expect(result.warnings).toEqual([])
  })

  // Ventana asumida de 3 h para pautas sin hora de llegada: el choque deja de ser un hecho
  // y pasa a ser una suposición, así que avisa (confirmable) en vez de bloquear.
  it('avisa (no bloquea) cuando el choque solo existe bajo la ventana asumida de 3 h', () => {
    // Existente 13:00 sin cierre → se asume 13:00–16:00. Nueva a las 15:00 cae dentro.
    const candidate = { recurso_ids: ['r1'], salida: '15:00', llegada: null }
    const existente = {
      id: 'p2',
      recurso_ids: ['r1'],
      salida: '13:00',
      llegada: null,
      client_name: 'B',
    }
    const result = resourceConflicts(candidate, [existente], usersById)

    expect(result.blocking).toEqual([])
    expect(result.warnings).toEqual([
      { kind: 'probable_overlap', resourceId: 'r1', name: 'Nadia Torres', pauta: existente },
    ])
  })

  it('fuera de la ventana asumida de 3 h no avisa nada', () => {
    // Existente 13:00 sin cierre → 13:00–16:00. Nueva a las 16:30 queda fuera.
    const candidate = { recurso_ids: ['r1'], salida: '16:30', llegada: null }
    const existente = { id: 'p2', recurso_ids: ['r1'], salida: '13:00', llegada: null }
    const result = resourceConflicts(candidate, [existente], usersById)

    expect(result.blocking).toEqual([])
    expect(result.warnings).toEqual([])
  })

  it('sigue BLOQUEANDO cuando el choque se deduce de horas reales, sin suponer nada', () => {
    // La nueva sale 14:00 (sin cierre) y la existente es 14:00–14:30 real: el instante de
    // salida cae dentro de un rango conocido, así que el choque es un hecho, no una hipótesis.
    const candidate = { recurso_ids: ['r1'], salida: '14:00', llegada: null }
    const existente = {
      id: 'p2',
      recurso_ids: ['r1'],
      salida: '14:00',
      llegada: '14:30',
      client_name: 'RE/MAX',
    }
    const result = resourceConflicts(candidate, [existente], usersById)

    expect(result.blocking).toHaveLength(1)
    expect(result.warnings).toEqual([])
  })

  it('el aviso de solape probable no se filtra por previousRecursoIds (mover la hora debe avisar)', () => {
    const candidate = { recurso_ids: ['r1'], salida: '15:00', llegada: null }
    const existente = { id: 'p2', recurso_ids: ['r1'], salida: '13:00', llegada: null }
    // 'r1' ya estaba asignado antes del cambio: aun así debe avisar, porque lo que cambió
    // fue el horario.
    const result = resourceConflicts(candidate, [existente], usersById, ['r1'])

    expect(result.warnings.map((w) => w.kind)).toEqual(['probable_overlap'])
  })

  it('trata un recurso externo (ext:) igual que un empleado', () => {
    const candidate = { recurso_ids: ['ext:r2'], salida: '09:00', llegada: '10:00' }
    const clashing = {
      id: 'p2',
      recurso_ids: ['ext:r2'],
      salida: '09:30',
      llegada: '10:30',
      client_name: 'B',
    }
    const result = resourceConflicts(candidate, [clashing], usersById)
    expect(result.blocking[0].name).toBe('Alan Puentes')
  })

  // Pauta de grupo: una grabación que cubre varias cuentas se registra como una pauta por
  // cuenta, todas a la misma hora. Marcadas como la misma salida (`sesion_id`) no son choque
  // ni carga; sin ese dato siguen bloqueando, que es lo correcto para dos pautas de verdad.
  it('no bloquea ni cuenta las pautas de la MISMA salida (grupo de cuentas)', () => {
    const candidate = {
      recurso_ids: ['r1'],
      salida: '09:00',
      llegada: '11:00',
      sesion_id: 's1',
    }
    const sameDay = [
      {
        id: 'p2',
        recurso_ids: ['r1'],
        salida: '09:00',
        llegada: '11:00',
        client_name: 'San Lucas Riñones',
        sesion_id: 's1',
      },
      {
        id: 'p3',
        recurso_ids: ['r1'],
        salida: '09:00',
        llegada: '11:00',
        client_name: 'San Lucas Cardio',
        sesion_id: 's1',
      },
    ]
    const result = resourceConflicts(candidate, sameDay, usersById)
    expect(result.blocking).toEqual([])
    expect(result.warnings).toEqual([])
  })

  it('sin sesión compartida, dos pautas a la misma hora siguen bloqueando', () => {
    const candidate = { recurso_ids: ['r1'], salida: '09:00', llegada: '11:00' }
    const sameDay = [
      {
        id: 'p2',
        recurso_ids: ['r1'],
        salida: '09:00',
        llegada: '11:00',
        client_name: 'Otra marca',
      },
    ]
    expect(resourceConflicts(candidate, sameDay, usersById).blocking).toHaveLength(1)
  })

  it('el límite diario cuenta SALIDAS: un grupo de 3 cuentas + 1 pauta aparte no avisa', () => {
    const candidate = { recurso_ids: ['r1'], salida: null, llegada: null }
    const grupo = (id, client_name) => ({
      id,
      recurso_ids: ['r1'],
      salida: '09:00',
      llegada: '11:00',
      client_name,
      sesion_id: 'grupo',
    })
    const sameDay = [
      grupo('p2', 'San Lucas A'),
      grupo('p3', 'San Lucas B'),
      grupo('p4', 'San Lucas C'),
    ]
    // 3 filas pero una sola salida + la candidate = 2 salidas, por debajo del límite de 3.
    const result = resourceConflicts(candidate, sameDay, usersById)
    expect(result.warnings).toEqual([])
  })
})

describe('salidasVinculables / hermanasDeSalida', () => {
  const candidate = { id: 'p1', salida: '09:00', client_name: 'Clínica San Lucas' }

  it('agrupa por sesión las pautas del mismo día a la misma hora', () => {
    const sameDay = [
      { id: 'p2', salida: '09:00', client_name: 'San Lucas Riñones', sesion_id: 's1' },
      { id: 'p3', salida: '09:00', client_name: 'San Lucas Cardio', sesion_id: 's1' },
      { id: 'p4', salida: '14:00', client_name: 'Otra a otra hora' },
    ]
    const opciones = salidasVinculables(candidate, sameDay)
    expect(opciones).toHaveLength(1)
    expect(opciones[0].sesionId).toBe('s1')
    expect(opciones[0].label).toBe('San Lucas Riñones, San Lucas Cardio')
  })

  it('una pauta sin sesión se ofrece como su propia opción, con sesionId null', () => {
    const sameDay = [{ id: 'p2', salida: '09:00:00', client_name: 'Bellezza' }]
    const [opcion] = salidasVinculables(candidate, sameDay)
    expect(opcion.sesionId).toBe(null)
    expect(opcion.pautas.map((p) => p.id)).toEqual(['p2'])
  })

  it('no ofrece las pautas que ya son de su misma sesión, ni sin hora de salida', () => {
    const conSesion = { ...candidate, sesion_id: 's1' }
    const sameDay = [
      { id: 'p2', salida: '09:00', sesion_id: 's1' },
      { id: 'p3', salida: null, client_name: 'Sin hora' },
    ]
    expect(salidasVinculables(conSesion, sameDay)).toEqual([])
    expect(salidasVinculables({ ...candidate, salida: null }, sameDay)).toEqual([])
  })

  it('hermanasDeSalida devuelve las otras cuentas activas de la salida', () => {
    const pautas = [
      { id: 'p1', sesion_id: 's1' },
      { id: 'p2', sesion_id: 's1', client_name: 'B' },
      { id: 'p3', sesion_id: 's1', deleted_at: '2026-10-01', client_name: 'Borrada' },
      { id: 'p4', sesion_id: 's2', client_name: 'Otra salida' },
    ]
    expect(hermanasDeSalida({ id: 'p1', sesion_id: 's1' }, pautas).map((p) => p.id)).toEqual(['p2'])
    expect(hermanasDeSalida({ id: 'p1', sesion_id: null }, pautas)).toEqual([])
  })
})

describe('sumCnpAudiovisual', () => {
  const cnp = (over = {}) => ({ status: 'Terminado', pieces: [], is_audiovisual: true, ...over })

  it('sin CNP da 0 / 0', () => {
    expect(sumCnpAudiovisual([])).toEqual({ solicitudes: 0, entregados: 0 })
    expect(sumCnpAudiovisual(undefined)).toEqual({ solicitudes: 0, entregados: 0 })
  })

  it('los 3 CNP terminados de octubre de Team Sabrina dan 3 solicitadas y 3 entregadas', () => {
    expect(sumCnpAudiovisual([cnp(), cnp(), cnp()])).toEqual({ solicitudes: 3, entregados: 3 })
  })

  it('un CNP abierto con 3 piezas solo entrega las tildadas', () => {
    const abierto = cnp({
      status: 'En proceso',
      pieces: [{ done: true }, { done: false }, { done: true }],
    })
    expect(sumCnpAudiovisual([abierto])).toEqual({ solicitudes: 3, entregados: 2 })
  })

  it('no toca el conteo de las pautas', () => {
    const pauta = { status: 'realizada', formats: ['V'], piezas_totales: 4, piezas_editadas: 2 }
    expect(sumPiezasVideoForLine([pauta])).toEqual({ piezas: 4, editadas: 2 })
  })
})

// ─── Piezas editadas «al último día del mes» (desde noviembre 2026) ─────────

describe('usaEditadasFinDeMes', () => {
  it('rige desde noviembre 2026 y no antes', () => {
    expect(usaEditadasFinDeMes(2026, 9)).toBe(false)
    expect(usaEditadasFinDeMes(2026, 10)).toBe(false)
    expect(usaEditadasFinDeMes(2026, 11)).toBe(true)
    expect(usaEditadasFinDeMes(2026, 12)).toBe(true)
  })

  it('cruza el año: enero 2027 usa la regla, enero 2026 no', () => {
    expect(usaEditadasFinDeMes(2027, 1)).toBe(true)
    expect(usaEditadasFinDeMes(2026, 1)).toBe(false)
  })
})

describe('finDeMesISO / inicioMesISO / inicioCorteISO', () => {
  it('arma el último día de cada mes', () => {
    expect(finDeMesISO(2026, 11)).toBe('2026-11-30')
    expect(finDeMesISO(2026, 12)).toBe('2026-12-31')
    expect(finDeMesISO(2027, 1)).toBe('2027-01-31')
  })

  it('maneja febrero, bisiesto y no bisiesto', () => {
    expect(finDeMesISO(2027, 2)).toBe('2027-02-28')
    expect(finDeMesISO(2028, 2)).toBe('2028-02-29')
  })

  it('el primer día del mes lleva ceros a la izquierda', () => {
    expect(inicioMesISO(2027, 3)).toBe('2027-03-01')
    expect(inicioMesISO(2026, 11)).toBe('2026-11-01')
  })

  it('el corte es el 1-nov-2026', () => {
    expect(inicioCorteISO()).toBe('2026-11-01')
  })
})

describe('listasAFechaPorPauta', () => {
  it('suma las listas de los lotes de una pauta por formato', () => {
    const m = listasAFechaPorPauta([
      { pieza_id: 'a', pauta_id: 'p1', formato: 'V', listas: 2 },
      { pieza_id: 'b', pauta_id: 'p1', formato: 'V', listas: 3 },
      { pieza_id: 'c', pauta_id: 'p1', formato: 'R', listas: 1 },
      { pieza_id: 'd', pauta_id: 'p2', formato: 'F', listas: 5 },
    ])
    expect(m.get('p1')).toEqual({ V: 5, R: 1 })
    expect(m.get('p2')).toEqual({ F: 5 })
  })

  it('tolera null, vacío y filas incompletas', () => {
    expect(listasAFechaPorPauta(null).size).toBe(0)
    expect(listasAFechaPorPauta([{ pauta_id: 'p1' }, {}]).size).toBe(0)
  })
})

describe('withEditadasAFecha', () => {
  const pauta = (over = {}) => ({
    id: 'p1',
    status: 'realizada',
    formats: ['V', 'R'],
    piezas_por_formato: { V: { salieron: 4, editadas: 4 }, R: { salieron: 3, editadas: 3 } },
    ...over,
  })

  it('reemplaza lo editado por lo que estaba listo en la fecha', () => {
    const [out] = withEditadasAFecha([pauta()], new Map([['p1', { V: 1, R: 2 }]]))
    expect(out.piezas_por_formato.V).toEqual({ salieron: 4, editadas: 1 })
    expect(out.piezas_por_formato.R).toEqual({ salieron: 3, editadas: 2 })
  })

  it('no deja editadas por encima de lo que salió', () => {
    const [out] = withEditadasAFecha([pauta()], new Map([['p1', { V: 99, R: 3 }]]))
    expect(out.piezas_por_formato.V.editadas).toBe(4)
  })

  it('un formato sin lotes (o una pauta sin filas) queda en 0, aunque hoy diga otra cosa', () => {
    const [sinLotes] = withEditadasAFecha([pauta()], new Map([['p1', { V: 2 }]]))
    expect(sinLotes.piezas_por_formato.R.editadas).toBe(0)
    const [sinFilas] = withEditadasAFecha([pauta()], new Map())
    expect(sinFilas.piezas_por_formato.V.editadas).toBe(0)
    expect(sinFilas.piezas_por_formato.R.editadas).toBe(0)
  })

  it('recalcula también la columna cruda piezas_editadas (Σ de formatos, video + foto)', () => {
    const conFoto = pauta({
      formats: ['V', 'R', 'F'],
      piezas_totales: 17,
      piezas_editadas: 17,
      piezas_por_formato: {
        V: { salieron: 4, editadas: 4 },
        R: { salieron: 3, editadas: 3 },
        F: { salieron: 10, editadas: 10 },
      },
    })
    const [out] = withEditadasAFecha([conFoto], new Map([['p1', { V: 1, R: 2, F: 6 }]]))
    expect(out.piezas_editadas).toBe(9)
    // Lo que salió no se toca.
    expect(out.piezas_totales).toBe(17)
  })

  it('no toca lo que salió (sigue vivo)', () => {
    const [out] = withEditadasAFecha([pauta()], new Map([['p1', { V: 1, R: 1 }]]))
    expect(out.piezas_por_formato.V.salieron).toBe(4)
    expect(out.piezas_por_formato.R.salieron).toBe(3)
  })

  it('pauta legacy sin desglose: editadas = min(totales, Σ listas)', () => {
    const legacy = {
      id: 'p9',
      status: 'realizada',
      formats: ['V'],
      piezas_totales: 5,
      piezas_editadas: 5,
    }
    const [a] = withEditadasAFecha([legacy], new Map([['p9', { V: 2 }]]))
    expect(a.piezas_editadas).toBe(2)
    const [b] = withEditadasAFecha([legacy], new Map([['p9', { V: 20 }]]))
    expect(b.piezas_editadas).toBe(5)
  })

  it('NO muta la entrada', () => {
    const original = pauta()
    const snapshot = JSON.parse(JSON.stringify(original))
    withEditadasAFecha([original], new Map([['p1', { V: 0, R: 0 }]]))
    expect(original).toEqual(snapshot)
  })

  it('alimenta sumPiezasVideoForLine sin cambiar esa función', () => {
    const out = withEditadasAFecha([pauta()], new Map([['p1', { V: 1, R: 2 }]]))
    expect(sumPiezasVideoForLine(out)).toEqual({ piezas: 7, editadas: 3 })
  })

  it('el desglose Video 4K / Reel también refleja la fecha', () => {
    const out = withEditadasAFecha([pauta()], new Map([['p1', { V: 1, R: 2 }]]))
    const g = sumPiezasVideoBreakdownForLine(out)
    expect(g.video4k).toEqual({ piezas: 4, editadas: 1 })
    expect(g.reel).toEqual({ piezas: 3, editadas: 2 })
  })

  it('tolera null', () => {
    expect(withEditadasAFecha(null, null)).toEqual([])
  })
})

describe('piezasByPautaAFecha', () => {
  const lote = (id, over = {}) => ({
    id,
    es_lote: true,
    cantidad: 5,
    listas: 5,
    formato: 'V',
    ...over,
  })

  it('reemplaza listas por lo que había en la fecha', () => {
    const m = new Map([['p1', [lote('a'), lote('b')]]])
    const out = piezasByPautaAFecha(m, [
      { pieza_id: 'a', listas: 2 },
      { pieza_id: 'b', listas: 0 },
    ])
    expect(out.get('p1').map((l) => l.listas)).toEqual([2, 0])
  })

  it('un lote que no aparece (creado después de esa fecha) queda en 0', () => {
    const out = piezasByPautaAFecha(new Map([['p1', [lote('a')]]]), [])
    expect(out.get('p1')[0].listas).toBe(0)
  })

  it('no muta los lotes originales ni toca las filas que no son lote', () => {
    const original = lote('a')
    const suelta = { id: 's', es_lote: false, status: 'listo' }
    const out = piezasByPautaAFecha(new Map([['p1', [original, suelta]]]), [
      { pieza_id: 'a', listas: 1 },
    ])
    expect(original.listas).toBe(5)
    expect(out.get('p1')[1]).toBe(suelta)
  })

  it('tolera null', () => {
    expect(piezasByPautaAFecha(null, null).size).toBe(0)
  })
})

describe('pendientesPrevios', () => {
  it('cuenta solo video sin editar de las pautas previas', () => {
    const previas = [
      {
        status: 'realizada',
        formats: ['V', 'R', 'F'],
        piezas_por_formato: {
          V: { salieron: 4, editadas: 1 },
          R: { salieron: 2, editadas: 2 },
          F: { salieron: 10, editadas: 0 },
        },
      },
    ]
    expect(pendientesPrevios(previas)).toEqual({ piezas: 6, editadas: 3, pendientes: 3 })
  })

  it('sin pautas previas no hay pendientes', () => {
    expect(pendientesPrevios([])).toEqual({ piezas: 0, editadas: 0, pendientes: 0 })
    expect(pendientesPrevios(null)).toEqual({ piezas: 0, editadas: 0, pendientes: 0 })
  })
})

describe('muestraPendientesPrevios', () => {
  it('no aparece antes de la regla ni en su primer mes (no puede haber previos)', () => {
    expect(muestraPendientesPrevios(2026, 10)).toBe(false)
    expect(muestraPendientesPrevios(2026, 11)).toBe(false)
  })

  it('aparece desde el mes siguiente al corte, también al cruzar el año', () => {
    expect(muestraPendientesPrevios(2026, 12)).toBe(true)
    expect(muestraPendientesPrevios(2027, 1)).toBe(true)
  })
})

describe('horaPautaNoPosterior', () => {
  it('detecta una hora de pauta igual o anterior a la salida', () => {
    expect(horaPautaNoPosterior('09:00', '09:00')).toBe(true)
    expect(horaPautaNoPosterior('09:00:00', '08:30')).toBe(true)
  })
  it('acepta una hora de pauta posterior a la salida', () => {
    expect(horaPautaNoPosterior('08:00', '09:00')).toBe(false)
    expect(horaPautaNoPosterior('08:00:00', '09:00:00')).toBe(false)
  })
  it('no valida si falta alguna de las dos', () => {
    expect(horaPautaNoPosterior(null, '09:00')).toBe(false)
    expect(horaPautaNoPosterior('09:00', null)).toBe(false)
    expect(horaPautaNoPosterior(null, null)).toBe(false)
  })
})

describe('horasPautaLabel', () => {
  it('nombra salida y hora de pauta', () => {
    expect(horasPautaLabel({ salida: '08:00:00', llegada: '09:30:00' })).toBe(
      'Salida 08:00 A.M. · Pauta 09:30 A.M.',
    )
  })
  it('muestra solo la que exista', () => {
    expect(horasPautaLabel({ salida: '13:00:00', llegada: null })).toBe('Salida 01:00 P.M.')
    expect(horasPautaLabel({ salida: null, llegada: '09:00' })).toBe('Pauta 09:00 A.M.')
  })
  it('devuelve vacío sin horas', () => {
    expect(horasPautaLabel({ salida: null, llegada: null })).toBe('')
    expect(horasPautaLabel(null)).toBe('')
  })
})

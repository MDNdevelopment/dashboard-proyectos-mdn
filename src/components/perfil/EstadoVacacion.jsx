const META = {
  confirmed: ['Confirmada', 'bg-green-50 text-green-700'],
  tentative: ['Tentativa', 'bg-[#fff8e6] text-[#8a6600]'],
  completed: ['Cumplida', 'bg-[#ebe8dc] text-[#777]'],
}

/** Etiqueta de estado de una vacación (confirmada, tentativa o cumplida). */
export default function EstadoVacacion({ status }) {
  const [label, cls] = META[status] ?? META.confirmed
  return (
    <span className={`inline-block px-2.5 py-0.5 rounded-full text-[12px] font-bold ${cls}`}>
      {label}
    </span>
  )
}

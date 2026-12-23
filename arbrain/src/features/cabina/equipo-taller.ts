import type { Seguimiento } from './misiones'
import type { FilaTablero } from './tablero-modelo'
import { idHilo } from './origen-trabajos'

export interface RamaTaller {
  fila: FilaTablero
  equipo: RamaTaller[]
  jueces: RamaTaller[]
  evaluado?: string
}

/** Reorganiza las filas ya contabilizadas. Nunca suma la rama al contador.
 * Los nombres son solo presentación. Una relación incompleta queda plana. */
export function equipoTaller(filas: FilaTablero[], porFila: Map<FilaTablero, Seguimiento>) {
  const ramas = new Map<FilaTablero['id'], RamaTaller>()
  for (const fila of filas) ramas.set(fila.id, { fila, equipo: [], jueces: [] })
  const padres = new Map<RamaTaller, RamaTaller>()
  const raices: RamaTaller[] = []
  for (const rama of ramas.values()) {
    const f = rama.fila
    const m = porFila.get(f)
    const miembro = m?.miembros.find(a => a.fila === f)
    // La API ya valida la identidad de ambos extremos de la evaluación.
    const evalua = f.evaluacionDe
    // Una pregunta o un fallo exige acción incluso si el equipo está plegado.
    if (!evalua && f.columna !== 'trabajando') { raices.push(rama); continue }
    const id = evalua ?? miembro?.dirigidoPor ?? miembro?.lanzadoPor ?? f.padre
    const padre = id != null ? ramas.get(id) : undefined
    const referencia = m?.miembros.find(a => a.id === id)
    const valido = padre && padre.fila.tipo === f.tipo && idHilo(padre.fila.origen) === idHilo(f.origen)
      && (!referencia || referencia.fila === padre.fila)
      && (!f.padre || f.turno === padre.fila.turno)
    if (evalua) rama.evaluado = referencia?.nombre ?? f.nombreEvaluado ?? (valido ? padre.fila.nombre : undefined)
    let ancestro = padre
    while (ancestro && ancestro !== rama) ancestro = padres.get(ancestro)
    if (!valido || ancestro === rama) { raices.push(rama); continue }
    padres.set(rama, padre)
    if (evalua) padre.jueces.push(rama)
    else padre.equipo.push(rama)
  }
  return raices
}

export function contieneFila(rama: RamaTaller, id: number | string): boolean {
  return rama.fila.id === id || [...rama.equipo, ...rama.jueces].some(h => contieneFila(h, id))
}

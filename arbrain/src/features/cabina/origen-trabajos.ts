import type { Terminal, Trabajos } from './trabajos-modelo'

export const idHilo = (id?: string | null) => (id ?? '').replace(/^sdk:/, '')

/** La evaluación pertenece a la entrega. Si no hay autor en la foto, se conserva
 * el origen que verificó la API. Nunca se completa con la selección del chat. */
export function terminalesConOrigen(terminales: readonly Terminal[]) {
  const porId = new Map(terminales.map(t => [t.id, t.subagente]))
  return terminales.map(t => {
    const s = t.subagente
    if (!s?.evaluacionDe) return t
    const autor = porId.get(s.evaluacionDe)
    if (!autor || !(Date.parse(autor.creado) <= Date.parse(s.creado))) return t
    return { ...t, subagente: { ...s, origen: autor.origen || s.origen, nombreEvaluado: s.nombreEvaluado ?? autor.nombre } }
  })
}

/** Una conversación sin selección no es el grupo de trabajos sin dueño. */
export function trabajosDelHilo(d: Trabajos, hilo: string | null): Trabajos {
  const id = idHilo(hilo)
  const aqui = (origen?: string | null) => !!id && idHilo(origen) === id
  const terminales = terminalesConOrigen(d.terminales ?? []).filter(t => aqui(t.subagente?.origen))
  const propios = new Set(terminales.map(t => t.id))
  return {
    ...d, terminales, planes: [],
    preparando: d.preparando?.filter(x => aqui(x.origen)),
    internas: d.internas?.filter(x => aqui(x.conversacion)),
    misiones: d.misiones?.filter(m => m.miembros.some(a => propios.has(a.id))),
  }
}

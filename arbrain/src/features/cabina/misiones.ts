import type { FilaTablero } from './tablero-modelo'
import type { Juicio } from './trabajos-modelo'

/** Una asignación expresa, independiente del PID, la carpeta y el nombre de la sesión. */
export interface EncargoMision {
  id: number
  creado: string
  rol: string
  dirigidoPor?: number
  lanzadoPor?: number
  evalua?: number
  version?: string
  entrega?: { turno: number; resumen: string; piezas: { nombre: string; ruta: string }[] }
  dictamen?: { turno: number; resultado: string; motivo: string }
}
export interface MiembroMision extends EncargoMision {
  nombre: string
  modelo?: string
  cerrado?: string
  turno?: number
  salida?: number
  juicio?: Juicio
}
export interface Mision {
  id: string
  titulo: string
  objetivo: string
  miembros: MiembroMision[]
}

export interface Participante extends MiembroMision { fila?: FilaTablero }
export interface Seguimiento extends Mision { miembros: Participante[] }

export function agruparMisiones(misiones: Mision[], filas: FilaTablero[]): Seguimiento[] {
  const agentes = new Map(filas.filter(f => f.tipo === 'encargo' && typeof f.id === 'number').map(f => [f.id, f]))
  const grupos: Seguimiento[] = []
  for (const m of misiones) {
    const miembros = m.miembros.map(a => {
      const f = agentes.get(a.id)
      if (!f || f.creado !== a.creado) return a
      agentes.delete(a.id)
      return { ...a, juicio: a.juicio ?? f.juicio ?? undefined, fila: f }
    })
    if (miembros.length) grupos.push({ ...m, miembros })
  }
  // Sin vínculo declarado cada encargo responde por sí mismo. Los nombres nunca crean jerarquías.
  for (const f of agentes.values()) {
    grupos.push({ id: 'agente-' + f.id, titulo: f.nombre, objetivo: '', miembros: [{
      id: Number(f.id), creado: f.creado, nombre: f.nombre, rol: f.harness,
      modelo: f.modelo ?? undefined, fila: f, juicio: f.juicio ?? undefined,
    }] })
  }
  return grupos
}

export function pasosHasta(a: Participante, equipo: Participante[], campo: 'dirigidoPor' | 'lanzadoPor'): Participante[] {
  const cadena = [a]
  for (;;) {
    const siguiente = equipo.find(x => x.id === cadena[0][campo])
    if (!siguiente || cadena.includes(siguiente)) return cadena
    cadena.unshift(siguiente)
  }
}

/** La clave es la propia fila ya validada por id y creación. El juez abre la versión que revisa. */
export function seguimientoTaller(misiones: Mision[], filas: FilaTablero[]) {
  const porFila = new Map<FilaTablero, Seguimiento>()
  const grupos = agruparMisiones(misiones, filas)
  for (const m of grupos) {
    for (const a of m.miembros) if (a.fila) porFila.set(a.fila, m)
  }
  // Las filas sueltas ya tienen su lugar en Más actividad. El reparto registrado sobrevive al cierre.
  const registradas = new Set(misiones.map(m => m.id))
  const recientes = grupos.filter(m => registradas.has(m.id) && m.miembros.some(a =>
    a.cerrado || a.entrega || a.dictamen || a.fila?.columna === 'listo'))
  return { porFila, recientes }
}

export function autorDe(m: Seguimiento, id?: number) {
  const miembro = m.miembros.find(a => a.id === id)
  return miembro?.evalua ? m.miembros.find(a => a.id === miembro.evalua) : miembro
}

/**
 * Autoguardado del documento (7 dic 2026, Daniel: «prefiero autoguardado en lugar de un botón»).
 * Lógica pura, sin React: el rebote de escritura y qué hacer cuando la relectura de cada 3 s trae el disco.
 *
 * La guarda de concurrencia sigue en el servidor (PUT con `base`: si el disco ya no es esa versión, 409 y no se pisa).
 * Aquí se decide lo del cliente: lo que se escribe nunca lo pisa la relectura, y una versión que llega de fuera
 * (Levy, otra ventana) solo se adopta si no hay nada tuyo sin guardar.
 */

export const ESPERA_AUTOGUARDADO_MS = 800

export type AnteDisco = 'igual' | 'adoptar' | 'conflicto'

/**
 * La relectura trajo `enDisco` (hash de esa versión).
 *  · 'igual': es la versión sobre la que escribes o una que guardaste tú (la relectura pudo llegar antes que la respuesta del PUT).
 *  · 'adoptar': cambió fuera y no tienes nada pendiente: se toma lo del disco.
 *  · 'conflicto': cambió fuera y tienes texto sin guardar: no se pisa nada, se avisa.
 * Con un guardado en vuelo se espera a su respuesta ('igual'): el hash nuevo puede ser el propio.
 */
export function anteDisco(p: { enDisco: string; base: string; propios: ReadonlySet<string>; pendiente: boolean; enVuelo: boolean }): AnteDisco {
  if (p.enDisco === p.base || p.propios.has(p.enDisco) || p.enVuelo) return 'igual'
  return p.pendiente ? 'conflicto' : 'adoptar'
}

export type EstadoGuardado = 'guardado' | 'guardando' | 'conflicto' | 'error'

/** Lo que dice el indicador: lo pendiente del rebote ya cuenta como «Guardando…» (va a salir solo). */
export function estadoGuardado(p: { pendiente: boolean; enVuelo: boolean; conflicto: boolean; error: boolean }): EstadoGuardado {
  if (p.conflicto) return 'conflicto'
  if (p.enVuelo || p.pendiente) return 'guardando'
  return p.error ? 'error' : 'guardado'
}

interface Reloj { poner: (fn: () => void, ms: number) => unknown; quitar: (id: unknown) => void }
const RELOJ: Reloj = { poner: (fn, ms) => setTimeout(fn, ms), quitar: id => clearTimeout(id as ReturnType<typeof setTimeout>) }

/** Rebote: `programar` reinicia la espera; `ahora` corre ya lo pendiente (salir de la vista, ⌘S); `cancelar` lo descarta. */
export function crearRebote(fn: () => void, ms = ESPERA_AUTOGUARDADO_MS, reloj: Reloj = RELOJ) {
  let id: unknown = null
  const limpiar = () => { if (id !== null) { reloj.quitar(id); id = null } }
  return {
    programar() { limpiar(); id = reloj.poner(() => { id = null; fn() }, ms) },
    ahora() { const habia = id !== null; limpiar(); if (habia) fn(); return habia },
    cancelar: limpiar,
    get pendiente() { return id !== null },
  }
}

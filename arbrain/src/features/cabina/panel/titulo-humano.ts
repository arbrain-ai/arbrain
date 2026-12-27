/**
 * Títulos del Taller (20 dic 2026, Daniel: «títulos legibles, breves y humanos, 4–5 palabras… nunca exponer /model como
 * título»). Regla fija, sin modelo: no se manda texto de la conversación a ningún servicio para resumirlo. El nombre
 * completo sigue disponible para quien lo pida (title y aria-label de quien lo pinta).
 */
export const PALABRAS_TITULO = 5

/** Solo para evaluaciones vinculadas. El nombre registrado puede incluir ya el rol. */
export function nombreDeJuez(nombre: string, rol: string): string {
  const titulo = nombre.trim().replace(/^Juez\s*·\s*/i, '')
  return titulo && titulo !== rol ? rol + ' · ' + titulo : rol
}

/** Un título que es un comando (`/model gpt…`, `/goal …`) o una ruta no nombra nada para una persona. */
export function esTituloTecnico(texto: string) {
  const t = texto.trim()
  return !t || /^[/\\]/.test(t) || /^[a-z]+:\/\//i.test(t) || /^[a-z]:[\\/]/i.test(t) || /^[\w.-]+[\\/][\w.\\/-]+$/.test(t)
}

/** El título a pintar: el respaldo si es técnico o vacío; si no, sus primeras palabras, con «…» solo si se cortó. */
export function tituloHumano(completo: string | null | undefined, respaldo: string, palabras = PALABRAS_TITULO): string {
  const limpio = (completo ?? '').replace(/\s+/g, ' ').trim()
  if (esTituloTecnico(limpio)) return respaldo
  const partes = limpio.split(' ')
  // Un separador suelto («·», «-», «|») no cuenta como palabra: «Taller · Dirección y rediseño» conserva las cuatro.
  let n = 0, fin = partes.length
  for (let i = 0; i < partes.length; i++) {
    if (/[\p{L}\p{N}]/u.test(partes[i])) n++
    if (n > palabras) { fin = i; break }
  }
  if (fin === partes.length) return limpio
  return partes.slice(0, fin).join(' ').replace(/[\s·\-–—|:,;.]+$/u, '') + '…'
}

/**
 * Los títulos de una lista, breves pero distinguibles (ronda 2): si dos títulos DISTINTOS quedan iguales al recortarse
 * («Plan de la semana 1…» dos veces), los que chocan ganan palabras hasta separarse o quedar enteros. Dos títulos
 * idénticos de origen siguen idénticos: no se inventa una diferencia.
 */
export function titulosDistintos(completos: readonly string[], respaldo: string, palabras = PALABRAS_TITULO): string[] {
  const n = completos.map(() => palabras)
  const corto = (i: number) => tituloHumano(completos[i], respaldo, n[i])
  for (let vuelta = 0; vuelta < 12; vuelta++) {
    const vistos = new Map<string, number[]>()
    completos.forEach((_, i) => { const k = corto(i); vistos.set(k, [...(vistos.get(k) ?? []), i]) })
    let cambio = false
    for (const [k, idx] of vistos) {
      if (idx.length < 2 || !k.endsWith('…')) continue
      if (new Set(idx.map(i => completos[i].replace(/\s+/g, ' ').trim())).size < 2) continue
      for (const i of idx) { n[i] += 1; cambio = true }
    }
    if (!cambio) break
  }
  return completos.map((_, i) => corto(i))
}

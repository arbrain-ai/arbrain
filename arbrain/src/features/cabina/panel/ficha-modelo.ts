/**
 * La lectura de la ficha de un agente (21 dic 2026, Daniel: «el ochenta veinte de la información»). Lógica pura, sin
 * React ni red, con pruebas en tests/cabina/ficha-agente.test.ts. Tres preguntas de dueño:
 *   1. ¿Qué le pedí, en una línea? `objetivoBreve`: la primera frase del encargo si es humana; si no, el título seguro.
 *      Nunca una inferencia por modelo ni una lectura de archivo: solo texto que el registro ya tiene.
 *   2. ¿Qué ha hecho? `rastroFicha`: sus herramientas públicas agrupadas como el rastro del chat («Corrió 5 comandos»),
 *      con estado y tiempo cuando el CLI lo mandó. Sin comandos, rutas, salidas ni razonamiento.
 *   3. ¿Quién trabaja con él? `equipoFicha`: padre, hijos y jueces del MISMO árbol que pinta la lista (equipo-taller.ts:
 *      mismo hilo, mismo turno, sin ciclos), así la ficha no inventa vínculos que la lista no reconoce.
 */
import { tr, trMarca, trn } from '@/shared/i18n'
import { equipoTaller, type RamaTaller } from '../equipo-taller'
import type { Seguimiento } from '../misiones'
import { esfuerzoEnPalabras, type FilaTablero } from '../tablero-modelo'
import type { Actividad, Visible } from './actividad-modelo'

// ── 1. Objetivo en una línea ──

/** Frases de logística del encargo (leer un archivo, el modelo, el nivel, el worktree): no dicen qué se quiere lograr. */
const LOGISTICA = /(?:^|\s)(?:~\/|\/(?:private|tmp|Users|home|var)\/|[a-z]:[\\/])|\.md\b|^(?:lee|leer|abre|eres|modelo|solo (?:claude|codex|gpt|opus)|sin hijos|encargo de nivel|nivel \d|implementa en tu|comprueba toda|trabajas|\[)/i
const TOPE_OBJETIVO = 110

/** «Mejora el pulso… navegable.» → «Mejora el pulso… navegable». Si la primera frase es logística, el título manda. */
export function objetivoBreve(encargo: string | null | undefined, titulo: string): { texto: string; sintetizado: boolean } {
  const primera = (encargo ?? '').trim().split(/\n\s*\n|\n|(?<=[.!?¿¡])\s+(?=[A-ZÁÉÍÓÚÑ¿¡[])/)[0]?.replace(/\s+/g, ' ').trim() ?? ''
  const limpia = primera.replace(/[.;:]+$/, '')
  if (limpia.length < 12 || LOGISTICA.test(limpia) || sinSensibles(limpia) !== limpia) return { texto: titulo, sintetizado: false }
  if (limpia.length <= TOPE_OBJETIVO) return { texto: limpia, sintetizado: true }
  const corte = limpia.slice(0, TOPE_OBJETIVO).replace(/\s+\S*$/, '')
  return { texto: `${corte}…`, sintetizado: true }
}

// ── 2. Rastro público de herramientas ──

export type EstadoRastro = 'corriendo' | 'listo' | 'error'
export interface PasoRastro {
  clave: string
  tipo: 'herramientas' | 'avance' | 'error' | 'fin'
  estado: EstadoRastro
  /** En palabras de dueño, sin comando ni ruta: «Corrió 5 comandos», «Editó 2 archivos (+40 −3)». */
  texto: string
  /** Segundos reportados por el CLI para las herramientas del grupo; null si no los mandó (no se inventan). */
  seg: number | null
}

type Familia = { clave: string; uno: string; varios: string; vivo: string }
const FAMILIA: Record<string, Familia> = {
  Bash: { clave: 'comando', uno: trMarca('Corrió un comando'), varios: trMarca('Corrió {n} comandos'), vivo: trMarca('Corriendo un comando') },
  Read: { clave: 'leer', uno: trMarca('Leyó un archivo'), varios: trMarca('Leyó {n} archivos'), vivo: trMarca('Leyendo un archivo') },
  Edit: { clave: 'editar', uno: trMarca('Editó un archivo'), varios: trMarca('Editó {n} archivos'), vivo: trMarca('Editando un archivo') },
  Grep: { clave: 'buscar', uno: trMarca('Buscó en el código'), varios: trMarca('Buscó {n} veces en el código'), vivo: trMarca('Buscando en el código') },
  WebSearch: { clave: 'web', uno: trMarca('Buscó en la web'), varios: trMarca('Buscó {n} veces en la web'), vivo: trMarca('Buscando en la web') },
  WebFetch: { clave: 'pagina', uno: trMarca('Leyó una página web'), varios: trMarca('Leyó {n} páginas web'), vivo: trMarca('Leyendo una página web') },
  Agent: { clave: 'agente', uno: trMarca('Le pidió algo a otro agente'), varios: trMarca('Le pidió algo a {n} agentes'), vivo: trMarca('Esperando a otro agente') },
  TodoWrite: { clave: 'plan', uno: trMarca('Actualizó su plan'), varios: trMarca('Actualizó su plan {n} veces'), vivo: trMarca('Actualizando su plan') },
  Skill: { clave: 'habilidad', uno: trMarca('Usó una habilidad'), varios: trMarca('Usó {n} habilidades'), vivo: trMarca('Usando una habilidad') },
  otra: { clave: 'otra', uno: trMarca('Usó una herramienta'), varios: trMarca('Usó {n} herramientas'), vivo: trMarca('Usando una herramienta') },
}
const ALIAS: Record<string, string> = { Write: 'Edit', MultiEdit: 'Edit', NotebookEdit: 'Edit', Glob: 'Grep', Task: 'Agent', PowerShell: 'Bash' }
export const familiaDe = (nombre: string): Familia => FAMILIA[ALIAS[nombre] ?? nombre] ?? FAMILIA.otra

/** Quita del texto público lo que no debe viajar a la ficha: rutas, URLs (queda el dominio) y cadenas con forma de llave. */
export function sinSensibles(texto: string): string {
  // Un avance puede llegar como texto mixto o cortado entre marcas. Ante
  // una marca de pensamiento, descartar la línea completa, incluso sin cierre.
  if (/<!--\s*\/?thinking\b|<\/?(?:think|thinking|reasoning)\b|^(?:razonamiento[\s_-]+privado|private[\s_-]+reasoning)\b/i.test(texto.trim())) return ''
  return texto
    .replace(/https?:\/\/\S+/gi, url => {
      try { return new URL(url).hostname } catch { return '…' }
    })
    .replace(/\b(?:bearer\s+|(?:authorization|api[_-]?key|token|password|contraseña)\s*[:=]\s*).*/gi, '•••')
    .replace(/\b(?:sk|pk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{8,}/g, '•••')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '•••')
    .replace(/(?:\b[A-Za-z]:|\\\\[\w.$?-]+)([\\/])\1*(?:[^\\/"'\n:*?<>|]*[^\s\\/"':*?<>|]\1+)*[^\s\\/"':*?<>|,;()]*/g, '…')
    .replace(/(?:~|\.{1,2})?\/(?:[\w.@-]+\/)+[\w.@-]*/g, '…')
    .replace(/\s+/g, ' ').trim()
}
const unaLinea = (t: string, tope = 140) => {
  const l = sinSensibles(t.trim().split('\n', 1)[0])
  return l.length > tope ? `${l.slice(0, tope).replace(/\s+\S*$/, '')}…` : l
}

/**
 * Del registro de actividad (actividad-modelo.ts) al rastro de la ficha, en orden. Las herramientas consecutivas de la
 * misma familia se juntan en un renglón; los subagentes de su CLI (`sub`) y las entradas de Levy no entran (no son pasos
 * suyos hacia el dueño); «pensando» tampoco (es razonamiento). Avances = lo que dijo en voz alta, en una línea limpia.
 */
export function rastroFicha(a: Pick<Actividad, 'pasos' | 'resultados' | 'progreso' | 'corriendo'>): PasoRastro[] {
  const out: PasoRastro[] = []
  let grupo: { fam: Familia; ids: string[]; quita: number; pone: number } | null = null
  const cerrar = () => {
    if (!grupo) return
    const { fam, ids } = grupo
    const res = ids.map(id => a.resultados[id])
    const falla = res.find(r => r && !r.ok)
    const corriendo = a.corriendo && res.some(r => !r)
    const segs = ids.map(id => a.progreso[id]).filter((x): x is number => typeof x === 'number' && x > 0)
    const cambio = fam.clave === 'editar' && (grupo.quita || grupo.pone) ? ` (+${grupo.pone} −${grupo.quita})` : ''
    const base = ids.length === 1 ? (corriendo ? tr(fam.vivo) : tr(fam.uno)) : trn(ids.length, fam.uno, fam.varios)
    const codigo = falla?.codigo != null ? tr('falló con código {n}', { n: falla.codigo }) : falla ? tr('falló') : ''
    out.push({ clave: ids[0], tipo: 'herramientas', estado: falla ? 'error' : corriendo ? 'corriendo' : 'listo', texto: [base + cambio, codigo].filter(Boolean).join(' · '), seg: segs.length ? segs.reduce((x, y) => x + y, 0) : null })
    grupo = null
  }
  a.pasos.forEach((p: Visible, i) => {
    if (p.k === 'herramienta') {
      if (p.sub) return
      const fam = familiaDe(p.nombre)
      const res = a.resultados[p.id]
      // Un fallo corta el grupo: se ve en su lugar, no escondido dentro de «5 comandos».
      if (grupo && (grupo.fam !== fam || grupo.ids.some(id => a.resultados[id] && !a.resultados[id].ok))) cerrar()
      grupo ??= { fam, ids: [], quita: 0, pone: 0 }
      grupo.ids.push(p.id); grupo.quita += p.cambio?.quita ?? 0; grupo.pone += p.cambio?.pone ?? 0
      if (res && !res.ok) cerrar()
      return
    }
    if (p.k === 'texto' && !p.sub) { const l = unaLinea(p.texto); if (l) { cerrar(); out.push({ clave: `t${i}`, tipo: 'avance', estado: 'listo', texto: l, seg: null }) } return }
    if (p.k === 'error') { cerrar(); out.push({ clave: `e${i}`, tipo: 'error', estado: 'error', texto: unaLinea(p.texto) || tr('Error sin detalle'), seg: null }); return }
    if (p.k === 'fin') { cerrar(); out.push({ clave: `f${i}`, tipo: 'fin', estado: p.codigo === 0 && !p.detenido ? 'listo' : 'error', texto: p.detenido ? tr('Se detuvo el paso') : p.codigo === 0 ? tr('Terminó su turno') : tr('Su turno salió con código {n}', { n: p.codigo }), seg: null }) }
  })
  cerrar()
  return out
}

/** «34 pasos»: cada herramienta pública cuenta una vez, como el chat. */
export const pasosDe = (r: PasoRastro[], a: Pick<Actividad, 'pasos'>) => a.pasos.filter(p => p.k === 'herramienta' && !p.sub).length || r.filter(p => p.tipo === 'herramientas').length

// ── 3. Equipo: padre, hijos y jueces del mismo árbol ──

export interface Pariente { id: number | string; nombre: string; columna: FilaTablero['columna']; motivo: string; tipo: FilaTablero['tipo']; desde: number; fin: number }
export interface EquipoFicha { padre: Pariente | null; hijos: Pariente[]; jueces: Pariente[]; nietos: number }
const pariente = (f: FilaTablero): Pariente => ({ id: f.id, nombre: f.nombre, columna: f.columna, motivo: f.motivo, tipo: f.tipo, desde: f.desde, fin: f.fin })

/** Recorre el árbol de equipo-taller.ts para encontrar la rama de `id`. El árbol ya descartó ciclos y cruces de hilo. */
export function equipoFicha(filas: FilaTablero[], porFila: Map<FilaTablero, Seguimiento>, id: number | string): EquipoFicha {
  const raices = equipoTaller(filas, porFila)
  let hallada: { rama: RamaTaller; padre: RamaTaller | null } | null = null
  const visto = new Set<RamaTaller>()
  const pila: { rama: RamaTaller; padre: RamaTaller | null }[] = raices.map(rama => ({ rama, padre: null }))
  while (pila.length && !hallada) {
    const x = pila.pop()!
    if (visto.has(x.rama)) continue
    visto.add(x.rama)
    if (x.rama.fila.id === id && !x.rama.fila.evaluacionDe) { hallada = x; break }
    if (x.rama.fila.id === id && !hallada) hallada = x
    for (const r of [...x.rama.equipo, ...x.rama.jueces]) pila.push({ rama: r, padre: x.rama })
  }
  if (!hallada) return { padre: null, hijos: [], jueces: [], nietos: 0 }
  const unicos = (rs: RamaTaller[]) => [...new Map(rs.map(r => [String(r.fila.id), r])).values()].filter(r => r.fila.id !== id)
  const hijos = unicos(hallada.rama.equipo)
  return {
    padre: hallada.padre && hallada.padre.fila.id !== id ? pariente(hallada.padre.fila) : null,
    hijos: hijos.map(r => pariente(r.fila)),
    jueces: unicos(hallada.rama.jueces).map(r => pariente(r.fila)),
    nietos: hijos.reduce((n, r) => n + r.equipo.length, 0),
  }
}

// ── Tokens: propios contra equipo, sin contar a nadie dos veces ──

/** Suma los tokens medidos de los hijos (cada id una sola vez). `medidos` de `total` dice cuántos reportaron cifra. */
export function tokensEquipo(hijos: { id: number | string; tokens: number | null }[]): { tokens: number | null; medidos: number; total: number } {
  const unicos = [...new Map(hijos.map(h => [String(h.id), h])).values()]
  const con = unicos.filter(h => typeof h.tokens === 'number' && h.tokens > 0)
  return { tokens: con.length ? con.reduce((n, h) => n + (h.tokens as number), 0) : null, medidos: con.length, total: unicos.length }
}

// ── Navegación: la pila de fichas ──

/** Abrir `id` desde la ficha `actual`: se apila la actual; si `id` ya estaba en la pila, se recorta ahí (sin bucles). */
export function pilaAlAbrir(pila: readonly number[], actual: number | null, id: number, tope = 24): number[] {
  if (actual == null || actual === id) return [...pila]
  const i = pila.indexOf(id)
  return i >= 0 ? pila.slice(0, i) : [...pila, actual].slice(-tope)
}

// ── Modelo legible en la fila ──

/** El título del modelo en la fila (21 dic 2026): nombre legible y un solo «pedido, sin medir», no uno por dato. */
export function tituloModelo(f: Pick<FilaTablero, 'harness' | 'coherencia'>, corto: { texto: string; medido: boolean }): string {
  const h = f.harness === 'claude' ? 'Claude' : f.harness === 'codex' ? 'Codex' : f.harness
  const e = f.coherencia?.esfuerzo
  const esf = !corto.medido && e?.estado === 'sin-medir' ? tr('esfuerzo {nivel}', { nivel: e.pedido }) : esfuerzoEnPalabras(f.coherencia)
  return [`${h} · ${corto.texto}`, esf].filter(Boolean).join(' · ') + (corto.medido ? '' : ` (${tr('pedido, sin medir')})`)
}

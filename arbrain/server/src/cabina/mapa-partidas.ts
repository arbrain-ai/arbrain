/**
 * Las partidas del modelo del mundo para Levy (3 dic 2026, herramienta `mapa` › listar_partidas y reproducir; pendiente 4 de
 * la etapa 2 de docs/builds/2026-12-02-modelo-del-mundo).
 *
 * El servidor corre en el Studio, junto a los datos del mundo: lee los índices del disco (nunca escribe) y lista sin
 * necesitar la app abierta. Tres orígenes, el mismo índice unido que arma la app (arbrain/src/features/mundo/partida-globo.ts
 * › unirIndices; tests/cabina/mapa-juego.test.ts de la web vigila que las dos orillas den los mismos números y títulos):
 *   · fase 1: `DIR_MUNDO/juego/partidas/indice.json` (arbrain/scripts/mundo/partidas.mjs);
 *   · motores v2 y v3: `DIR_MUNDO/partidas/v2|v3/indice.json` (arbrain/server/src/mundo/globo.ts).
 * Primero la fase 1 tal cual; luego las de los motores de la corrida más vieja a la más nueva. La última es la más reciente.
 */
import { readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { dirMundoDatos } from '../mundo/rutas.js'

export interface PartidaListada {
  id: string; numero: number; titulo: string; origen: string; turnos: number
  /** Cuántas preguntas juega (del archivo de la partida); null si no se pudo leer. */
  preguntas: number | null
  desde: string; hasta: string; corrida?: string; proposito?: string
}

const txt = (v: unknown) => (typeof v === 'string' ? v : '')
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** «20261203-1538-v3-768d» → «3 dic 15:38» (la misma regla que partida-globo.ts › fechaCorrida). */
export function fechaCorrida(corrida: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(corrida)
  return m ? `${Number(m[3])} ${MESES[Number(m[2]) - 1] ?? m[2]} ${m[4]}:${m[5]}` : null
}
export function tituloMotor(titulo: string, corrida: string, proposito: string): string {
  const f = fechaCorrida(corrida)
  return `${titulo}${f ? ` · corrida ${f}` : ''}${proposito === 'prueba' ? ' (prueba)' : ''}`
}

function leerJson(ruta: string): unknown {
  try { return JSON.parse(readFileSync(ruta, 'utf8')) } catch { return null }
}
/** Cuántas preguntas trae una partida, leído una vez por versión del archivo (tamaño y fecha). */
const cachePreguntas = new Map<string, { firma: string; n: number | null }>()
function preguntasDe(ruta: string): number | null {
  let firma = ''
  try { const s = statSync(ruta); firma = `${s.size}-${s.mtimeMs}` } catch { return null }
  const c = cachePreguntas.get(ruta)
  if (c && c.firma === firma) return c.n
  const p = leerJson(ruta) as { preguntas?: unknown } | null
  const n = Array.isArray(p?.preguntas) ? p.preguntas.length : null
  cachePreguntas.set(ruta, { firma, n })
  return n
}

/** El índice unido, leído del disco. [] si no hay ninguno. */
export function listarPartidasDisco(dir = dirMundoDatos()): PartidaListada[] {
  const fase1 = leerJson(join(dir, 'juego/partidas/indice.json')) as { partidas?: Record<string, unknown>[] } | null
  const fuera: PartidaListada[] = []
  const vistos = new Set<string>()
  for (const e of Array.isArray(fase1?.partidas) ? fase1.partidas : []) {
    const id = txt(e?.id), archivo = txt(e?.archivo)
    if (!id || !archivo || vistos.has(id)) continue
    vistos.add(id)
    // El archivo viene como URL de la app (/api/mundo/juego/partidas/<id>.json?v=…): en disco es juego/partidas/<nombre>.
    const nombre = basename(archivo.split('?')[0])
    fuera.push({ id, numero: Number(e.numero) || 0, titulo: txt(e.titulo) || id, origen: txt(e.origen) || 'fase-1', turnos: Number(e.turnos) || 0, preguntas: preguntasDe(join(dir, 'juego/partidas', nombre)), desde: txt(e.desde), hasta: txt(e.hasta) })
  }
  const extra: (PartidaListada & { corrida: string })[] = []
  for (const motor of ['v2', 'v3']) {
    const i = leerJson(join(dir, 'partidas', motor, 'indice.json')) as { partidas?: Record<string, unknown>[] } | null
    for (const e of Array.isArray(i?.partidas) ? i.partidas : []) {
      const id = txt(e?.id), archivo = txt(e?.archivo)
      if (!id || !archivo || vistos.has(id) || /[\\/]|\.\./.test(archivo)) continue
      vistos.add(id)
      const corrida = txt(e.corrida), proposito = txt(e.proposito)
      extra.push({ id, numero: 0, titulo: tituloMotor(txt(e.titulo) || id, corrida, proposito), origen: txt(e.origen) || `motor-${motor}`, turnos: Number(e.turnos) || 0, preguntas: preguntasDe(join(dir, 'partidas', motor, archivo)), desde: txt(e.desde), hasta: txt(e.hasta), corrida, ...(proposito ? { proposito } : {}) })
    }
  }
  extra.sort((a, b) => a.corrida.localeCompare(b.corrida) || a.id.localeCompare(b.id))
  let n = fuera.reduce((m, p) => Math.max(m, p.numero), 0)
  for (const e of extra) fuera.push({ ...e, numero: ++n })
  return fuera
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/**
 * La partida que Levy quiso decir: «ultima» (o «la más reciente»), el id exacto, el número («7», «partida 7») o una palabra
 * única del título. null si no hay una sola. La misma regla que control.ts › resolverIdPartida de la app.
 */
export function resolverPartida(consulta: string, lista: readonly PartidaListada[]): PartidaListada | null {
  const q = sinAcentos(String(consulta ?? ''))
  if (!q || !lista.length) return null
  if (/^(la )?(ultima|mas reciente|reciente|nueva|mas nueva)( partida)?$/.test(q)) return lista[lista.length - 1]
  const exacto = lista.find(p => sinAcentos(p.id) === q)
  if (exacto) return exacto
  const num = /(?:^|\s)0*(\d{1,3})$/.exec(q)?.[1]
  if (num) { const porNumero = lista.filter(p => String(p.numero) === num); if (porNumero.length === 1) return porNumero[0] }
  const fin = lista.filter(p => sinAcentos(p.id).endsWith(q))
  if (fin.length === 1) return fin[0]
  const titulo = lista.filter(p => sinAcentos(p.titulo).includes(q))
  return titulo.length === 1 ? titulo[0] : null
}

const ORIGEN: Record<string, string> = { 'fase-1': 'fase 1', 'motor-v2': 'motor v2', 'motor-v3': 'motor v3' }
/** Cuántas de los motores se listan como máximo (las más recientes): una corrida grande trae decenas. */
const TOPE_MOTOR = 30

/** La lista para Levy, una partida por línea. */
export function textoPartidas(lista: readonly PartidaListada[]): string {
  if (!lista.length) return 'No hay partidas en este equipo (la fase 1 se genera con node arbrain/scripts/mundo/partidas.mjs; las de los motores, al terminar una corrida).'
  const fase1 = lista.filter(p => !p.corrida), motor = lista.filter(p => p.corrida)
  const omitidas = Math.max(0, motor.length - TOPE_MOTOR)
  const linea = (p: PartidaListada, i: number, todas: readonly PartidaListada[]) =>
    `· ${p.numero} · ${p.id} · «${p.titulo}» · ${ORIGEN[p.origen] ?? p.origen} · ${p.turnos} turnos${p.preguntas != null ? ` · ${p.preguntas} preguntas` : ''}${p.desde && p.hasta ? ` · ${p.desde} → ${p.hasta}` : ''}${i === todas.length - 1 && p === lista[lista.length - 1] ? ' ← la más reciente' : ''}`
  const visibles = [...fase1, ...motor.slice(omitidas)]
  return [
    `${lista.length} partida(s), de la más vieja a la más nueva:`,
    ...visibles.map((p, i) => linea(p, i, visibles)),
    ...(omitidas ? [`(y ${omitidas} más antiguas de los motores sin listar; se reproducen igual por id o número)`] : []),
    'Para verla en el globo: mapa {accion:"reproducir", partida:"<id, número o ultima>"}.',
  ].join('\n')
}

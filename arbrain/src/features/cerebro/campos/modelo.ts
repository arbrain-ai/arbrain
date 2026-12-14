/**
 * El modelo de «Ver tu cerebro › Campos» (6 dic 2026): de la respuesta de /api/cerebro/campos y los nodos del grafo de
 * siempre sale lo que pinta el lienzo. Puro (sin DOM): probado en tests/cerebro/campos-modelo.test.ts.
 *
 *  · Cada campo es una neurona ancla. Color: oro = «estudia» (lado biológico), morado = «en-levy» (tu cerebro artificial).
 *    Daniel, 6 dic: «yo no pensaría en ningún campo tenue». Aquí nada se atenúa por estado; un «podado» del JSON se pinta
 *    neutro pero entero.
 *  · Tamaño = memorias que lo alimentan (raíz, para que el grande no se coma el lienzo). Brillo = cuántas cambiaron en 48 h.
 *  · Cinco lóbulos, uno por rama del árbol (la pregunta de la realidad que responde). En 3D son lóbulos de un cerebro; en
 *    2D, cinco zonas del mismo corte sagital.
 */
import type { CerebroNode } from '../types'
import { esDelAhora } from '../types'
import { trMarca } from '@/shared/i18n'

export type EstadoCampoVista = 'estudia' | 'en-levy' | 'podado'

export interface CampoVista { id: string; nombre: string; rama: number; estado: EstadoCampoVista; nota: string; firma: 'dicho' | 'lectura' }
export interface RamaVista { n: number; disciplina: string; pregunta: string; familia: string }

/** Lo que responde /api/cerebro/campos. */
export interface RespuestaCampos {
  ok: boolean
  razon?: string
  campos: CampoVista[]
  ramas: RamaVista[]
  /** memoria (id del grafo) → sus 1–2 campos, el primero manda */
  asignacion: Record<string, { campos: string[]; porDefecto?: boolean }>
  metodo: string
  resumen?: { total: number; nuevas: number; cambiadas: number; conservadas: number; fijas: number; borradas: number; porDefecto: number }
  errores: string[]
}

export const URL_CAMPOS = '/api/cerebro/campos'

/** Las ramas por omisión (si el JSON no trae «arbol»): las cinco preguntas de la realidad. */
export const RAMAS_BASE: RamaVista[] = [
  { n: 1, disciplina: 'Metafísica', pregunta: '¿Qué existe?', familia: 'Ciencias naturales' },
  { n: 2, disciplina: 'Epistemología y lógica', pregunta: '¿Cómo sé que algo es verdad?', familia: 'Ciencias formales' },
  { n: 3, disciplina: 'Ética y política', pregunta: '¿Cómo debemos vivir, solos y juntos?', familia: 'Ciencias sociales' },
  { n: 4, disciplina: 'Estética y sentido', pregunta: '¿Qué es bello y qué significa?', familia: 'Humanidades y artes' },
  { n: 5, disciplina: 'Teleología', pregunta: '¿Para qué?', familia: 'Campos aplicados' },
]

/**
 * El lóbulo de cada rama, como en un cerebro de verdad: ¿para qué? (propósito, plan) en el frontal; la lógica y el número
 * en el parietal; ¿qué existe? (percibir el mundo) en el occipital; el sentido, la lengua y la memoria en el temporal;
 * cómo vivir con otros (emoción, vínculo) en el límbico, al centro.
 */
export const LOBULO: Record<number, { nombre: string; p3: [number, number, number]; p2: [number, number] }> = {
  5: { nombre: trMarca('Lóbulo frontal'), p3: [38, 10, 0], p2: [0.62, -0.18] },
  2: { nombre: trMarca('Lóbulo parietal'), p3: [-4, 30, 0], p2: [0.02, -0.62] },
  1: { nombre: trMarca('Lóbulo occipital'), p3: [-42, 4, 0], p2: [-0.66, -0.12] },
  4: { nombre: trMarca('Lóbulo temporal'), p3: [8, -24, 6], p2: [0.2, 0.56] },
  3: { nombre: trMarca('Sistema límbico'), p3: [-6, 0, -4], p2: [-0.3, 0.38] },
}

export const COLOR_ESTADO: Record<EstadoCampoVista, { hex: string; rgb: [number, number, number]; etiqueta: string }> = {
  estudia: { hex: '#FFA51F', rgb: [255, 165, 31], etiqueta: trMarca('Estudias') },
  'en-levy': { hex: '#A968F7', rgb: [169, 104, 247], etiqueta: trMarca('En tu cerebro artificial') },
  podado: { hex: '#A1A1AA', rgb: [161, 161, 170], etiqueta: trMarca('Podado') },
}

export interface MemoriaEnCampo { node: CerebroNode; campos: string[]; ahora: boolean; porDefecto: boolean }

export interface CampoModelo {
  campo: CampoVista
  /** Memorias que lo alimentan (como primero o segundo campo), lo reciente primero. */
  memorias: MemoriaEnCampo[]
  /** Cuántas de ellas son su campo principal. */
  principales: number
  recientes: number
  /** Radio en unidades del mundo (3D ≈ ±60). Crece con la raíz de las memorias. */
  radio: number
  /** 0..1: brillo extra por cambios en 48 h (3 o más = pleno). */
  brillo: number
}

export interface LazoCampos { a: string; b: string; peso: number }

export interface ModeloCampos {
  campos: CampoModelo[]
  porId: Map<string, CampoModelo>
  ramas: RamaVista[]
  memorias: MemoriaEnCampo[]
  /** Campos que comparten memorias: los axones entre lóbulos. */
  lazos: LazoCampos[]
  recientes: number
}

export const radioCampo = (n: number) => 2.3 + 0.72 * Math.pow(n, 0.43)
export const brilloCampo = (recientes: number) => Math.min(1, recientes / 3)

const MEMORIA: ReadonlySet<CerebroNode['type']> = new Set(['user', 'project', 'feedback', 'reference'])

export function construirModelo(r: Pick<RespuestaCampos, 'campos' | 'ramas' | 'asignacion'>, nodes: readonly CerebroNode[], ahora = Date.now()): ModeloCampos {
  const porId = new Map<string, CampoModelo>()
  const ramasUsadas = new Set(r.campos.map((c) => c.rama))
  for (const c of r.campos) porId.set(c.id, { campo: c, memorias: [], principales: 0, recientes: 0, radio: 0, brillo: 0 })
  const memorias: MemoriaEnCampo[] = []
  const pares = new Map<string, number>()
  for (const n of nodes) {
    if (!MEMORIA.has(n.type)) continue
    const a = r.asignacion[n.id]
    const campos = (a?.campos ?? []).filter((c) => porId.has(c)).slice(0, 2)
    if (!campos.length) continue
    const m: MemoriaEnCampo = { node: n, campos, ahora: esDelAhora(n, ahora), porDefecto: !!a?.porDefecto }
    memorias.push(m)
    campos.forEach((c, i) => {
      const cm = porId.get(c)!
      cm.memorias.push(m)
      if (i === 0) cm.principales++
      if (m.ahora) cm.recientes++
    })
    if (campos.length === 2) {
      const k = [...campos].sort().join('|')
      pares.set(k, (pares.get(k) ?? 0) + 1)
    }
  }
  const fecha = (m: MemoriaEnCampo) => Date.parse(m.node.editedAt ?? '') || Date.parse(m.node.date ?? '') || 0
  for (const cm of porId.values()) {
    cm.memorias.sort((x, y) => Number(y.ahora) - Number(x.ahora) || fecha(y) - fecha(x) || x.node.title.localeCompare(y.node.title))
    cm.radio = radioCampo(cm.memorias.length)
    cm.brillo = brilloCampo(cm.recientes)
  }
  const lazos = [...pares.entries()].map(([k, peso]) => { const [a, b] = k.split('|'); return { a, b, peso } }).sort((x, y) => y.peso - x.peso)
  return {
    campos: [...porId.values()],
    porId,
    ramas: (r.ramas.length ? r.ramas : RAMAS_BASE).filter((x) => ramasUsadas.has(x.n)),
    memorias,
    lazos,
    recientes: memorias.filter((m) => m.ahora).length,
  }
}

// ── Acomodo (determinista) ──────────────────────────────────────────────────────────────────────────────────────

export function hash32(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}
export function azar(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type V3 = [number, number, number]
export interface Acomodo {
  campos: Map<string, V3>
  lobulos: { rama: RamaVista; nombre: string; centro: V3; radio: number }[]
  memorias: Map<string, V3>
}

/**
 * Dónde va cada cosa. `dim` 3 = cerebro en volumen (x adelante, y arriba, z a los lados); 2 = el mismo corte en un plano
 * (z = 0). Los campos de un lóbulo se empacan en espiral sin tocarse (el más grande al centro); los lóbulos se separan si
 * se pisan; cada memoria flota alrededor de su campo principal y, si tiene segundo, se inclina hacia él (puente).
 */
export function acomodar(m: ModeloCampos, dim: 2 | 3): Acomodo {
  const campos = new Map<string, V3>()
  const lobulos: Acomodo['lobulos'] = []
  const ESCALA2: [number, number] = [96, 66]
  // 1) empacar cada lóbulo alrededor de su centro local (0,0,0)
  const locales = m.ramas.map((rama) => {
    const cs = m.campos.filter((c) => c.campo.rama === rama.n).sort((a, b) => b.radio - a.radio || a.campo.id.localeCompare(b.campo.id))
    const puestos: { id: string; p: V3; r: number }[] = []
    for (const c of cs) {
      const nube = c.radio + (dim === 2 ? 4.2 : 2.6) + Math.sqrt(c.memorias.length) * 0.5
      if (!puestos.length) { puestos.push({ id: c.campo.id, p: [0, 0, 0], r: nube }); continue }
      for (let k = 1; k < 4000; k++) {
        const t = k * 0.35
        const d = 1.1 * Math.sqrt(t) * 2.2
        const p: V3 = dim === 3
          ? [Math.cos(t * 2.399) * d * Math.cos(t * 0.7), Math.sin(t * 0.7) * d * 0.8, Math.sin(t * 2.399) * d * Math.cos(t * 0.7)]
          : [Math.cos(t * 2.399) * d * 1.35, Math.sin(t * 2.399) * d * 0.9, 0]
        if (puestos.every((q) => Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]) > q.r + nube)) { puestos.push({ id: c.campo.id, p, r: nube }); break }
      }
    }
    let radio = 4
    for (const q of puestos) radio = Math.max(radio, Math.hypot(...q.p) + q.r)
    return { rama, puestos, radio }
  })
  // 2) centros de los lóbulos: su sitio en el cerebro, separados si se pisan
  const centros: V3[] = locales.map(({ rama }) => {
    const l = LOBULO[rama.n] ?? { p3: [0, 0, 0], p2: [0, 0] }
    return dim === 3 ? [...l.p3] as V3 : [l.p2[0] * ESCALA2[0], l.p2[1] * ESCALA2[1], 0]
  })
  for (let it = 0; it < 200; it++) {
    let movio = false
    for (let i = 0; i < centros.length; i++) for (let j = i + 1; j < centros.length; j++) {
      const a = centros[i], b = centros[j]
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
      const d = Math.hypot(dx, dy, dz) || 0.01
      const min = (locales[i].radio + locales[j].radio) * (dim === 3 ? 0.85 : 1.08) + (dim === 3 ? 2 : 9)
      if (d < min) {
        const f = (min - d) / 2 / d
        a[0] -= dx * f; a[1] -= dy * f; a[2] -= dz * f
        b[0] += dx * f; b[1] += dy * f; b[2] += dz * f
        movio = true
      }
    }
    if (!movio) break
  }
  locales.forEach(({ rama, puestos, radio }, i) => {
    const c = centros[i]
    for (const q of puestos) campos.set(q.id, [c[0] + q.p[0], c[1] + q.p[1], c[2] + q.p[2]])
    lobulos.push({ rama, nombre: LOBULO[rama.n]?.nombre ?? rama.disciplina, centro: c, radio })
  })
  // 3) memorias: nube alrededor del campo principal; las de dos campos tienden el puente
  const memorias = new Map<string, V3>()
  for (const mem of m.memorias) {
    const p0 = campos.get(mem.campos[0])
    const c0 = m.porId.get(mem.campos[0])
    if (!p0 || !c0) continue
    const rnd = azar(hash32(mem.node.id))
    const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2
    const s = Math.sqrt(1 - u * u)
    let dir: V3 = dim === 3 ? [s * Math.cos(th), u, s * Math.sin(th)] : [Math.cos(th), Math.sin(th), 0]
    const p1 = mem.campos[1] ? campos.get(mem.campos[1]) : null
    if (p1) {
      const v: V3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]
      const l = Math.hypot(...v) || 1
      dir = [dir[0] * 0.55 + (v[0] / l) * 0.8, dir[1] * 0.55 + (v[1] / l) * 0.8, dir[2] * 0.55 + (v[2] / l) * 0.8]
      const ld = Math.hypot(...dir) || 1
      dir = [dir[0] / ld, dir[1] / ld, dir[2] / ld]
    }
    const lejos = c0.radio + 1.6 + Math.pow(rnd(), 0.8) * (2 + Math.sqrt(c0.memorias.length) * 0.62) + (p1 ? 1.5 : 0)
    memorias.set(mem.node.id, [p0[0] + dir[0] * lejos, p0[1] + dir[1] * lejos, p0[2] + dir[2] * lejos])
  }
  // centrar todo en el origen (la cámara orbita el centro del cerebro)
  const todos = [...campos.values()]
  if (todos.length) {
    const lo = [0, 1, 2].map((k) => Math.min(...todos.map((p) => p[k])))
    const hi = [0, 1, 2].map((k) => Math.max(...todos.map((p) => p[k])))
    const mid = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2)
    const mover = (p: V3) => { p[0] -= mid[0]; p[1] -= mid[1]; p[2] -= mid[2] }
    for (const p of campos.values()) mover(p)
    for (const p of memorias.values()) mover(p)
    for (const l of lobulos) mover(l.centro)
  }
  return { campos, lobulos, memorias }
}

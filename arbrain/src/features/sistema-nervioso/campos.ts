/**
 * Las neuronas del cerebro vivo (30 nov 2026, 06:40). El dueño: «más que un árbol sean neuronas, redes neuronales, sinapsis
 * que directamente decido descartar… por una parte el cerebro artificial que estamos construyendo y por otra mi cerebro
 * biológico». Su método: entender el macro para así descartar.
 *
 * Cada campo del conocimiento es una neurona en uno de dos hemisferios: el biológico (izquierda: lo que estudia ahora) y el
 * artificial (derecha: lo que vive en su cerebro artificial y Levy le trae cuando pregunta). Tres estados:
 *  · estudia: brilla y su sinapsis al órgano que alimenta se refuerza (con pulso).
 *  · en-levy: luz media, sinapsis delgada.
 *  · podado: descartado por este periodo; tenue, sin sinapsis, pero existe.
 * La lista vive en `.claude/memory/user/campos-del-conocimiento.json` (editable a mano). Aquí: leerla con tolerancia,
 * acomodarla en el lienzo y tejer la malla de fondo. Puro; probado en tests/sistema-nervioso/campos.test.ts.
 */
import { ORGANO, type IdOrgano, type Punto } from './modelo'

export const RUTA_CAMPOS = '.claude/memory/user/campos-del-conocimiento.json'
export const ESQUEMA_CAMPOS = 'arbrain.campos/v1'

export type Lado = 'biologico' | 'artificial'
export type EstadoCampo = 'estudia' | 'en-levy' | 'podado'
export interface Campo { id: string; nombre: string; rama: number | null; lado: Lado; estado: EstadoCampo; organo: IdOrgano; firma: 'dicho' | 'lectura'; nota: string }
export interface Campos { actualizado: string | null; periodo: string | null; campos: Campo[] }

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const txt = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null)
const ESTADOS: readonly EstadoCampo[] = ['estudia', 'en-levy', 'podado']

/** Lee el JSON con tolerancia: el campo sin id o nombre se descarta; lo desconocido toma el valor prudente. */
export function leerCampos(x: unknown): { campos: Campos | null; errores: string[] } {
  if (!obj(x) || !Array.isArray(x.campos)) return { campos: null, errores: ['campos-del-conocimiento.json no trae «campos».'] }
  const errores: string[] = []
  if (x.esquema !== ESQUEMA_CAMPOS) errores.push(`«esquema» debería ser «${ESQUEMA_CAMPOS}».`)
  const vistos = new Set<string>()
  const campos: Campo[] = []
  for (const c of x.campos) {
    const id = obj(c) ? txt(c.id) : null, nombre = obj(c) ? txt(c.nombre) : null
    if (!obj(c) || !id || !nombre) { errores.push('Un campo sin «id» o «nombre».'); continue }
    if (vistos.has(id)) { errores.push(`«${id}» está repetido.`); continue }
    vistos.add(id)
    const organo = txt(c.organo)
    campos.push({
      id, nombre,
      rama: typeof c.rama === 'number' && c.rama >= 1 && c.rama <= 5 ? c.rama : null,
      lado: c.lado === 'artificial' ? 'artificial' : 'biologico',
      estado: (ESTADOS as readonly unknown[]).includes(c.estado) ? c.estado as EstadoCampo : 'podado',
      organo: organo && organo in ORGANO ? organo as IdOrgano : 'norte',
      firma: c.firma === 'dicho' ? 'dicho' : 'lectura',
      nota: txt(c.nota) ?? '',
    })
  }
  return { campos: { actualizado: txt(x.actualizado), periodo: txt(x.periodo), campos }, errores }
}

/** El óvalo donde viven las neuronas (unidades del lienzo; el núcleo está en 0,0). */
export const OVALO = { rx: 920, ry: 610 }
/** Ángulos (grados, y hacia abajo) de cada hemisferio: el biológico a la izquierda, el artificial a la derecha. */
const ARCO: Record<Lado, [number, number]> = { biologico: [118, 242], artificial: [-62, 62] }

export interface NeuronaCampo extends Punto { c: Campo; r: number }

/** El ángulo (grados, 0..360, y hacia abajo) de un órgano visto desde el núcleo; el foco cae a mitad de su hemisferio. */
const anguloOrgano = (id: IdOrgano, lado: Lado) => {
  const o = ORGANO[id]
  if (id === 'foco') return lado === 'biologico' ? 180 : 0
  const a = Math.atan2(o.y, o.x) * 180 / Math.PI
  return lado === 'biologico' ? (a + 360) % 360 : a > 180 ? a - 360 : a
}

/**
 * Dónde va cada neurona. En su hemisferio, las vivas (estudia, en-levy) se ordenan por el ángulo del órgano que alimentan,
 * así su sinapsis es corta y no cruza el cerebro; alternan dos radios para que sus nombres no choquen. Las podadas van a
 * las puntas del arco, un poco más afuera (sueltas de la red). Determinista: el cielo no cambia entre aperturas.
 */
export function acomodarCampos(cs: readonly Campo[]): NeuronaCampo[] {
  const out: NeuronaCampo[] = []
  for (const lado of ['biologico', 'artificial'] as Lado[]) {
    const [a0, a1] = ARCO[lado]
    const deLado = cs.filter(c => c.lado === lado)
    const vivas = deLado.filter(c => c.estado !== 'podado')
      .map((c, i) => ({ c, i, a: anguloOrgano(c.organo, lado) }))
      .sort((x, y) => x.a - y.a || (x.c.estado === 'estudia' ? -1 : 0) - (y.c.estado === 'estudia' ? -1 : 0) || x.i - y.i)
    const podadas = deLado.filter(c => c.estado === 'podado')
    // Ranuras del arco: las podadas se reparten entre las dos puntas; las vivas llenan el medio.
    const antes = Math.ceil(podadas.length / 2)
    const orden: Campo[] = [...podadas.slice(0, antes), ...vivas.map(v => v.c), ...podadas.slice(antes)]
    const n = orden.length
    orden.forEach((c, k) => {
      const t = n === 1 ? 0.5 : k / (n - 1)
      const a = (a0 + (a1 - a0) * t) * Math.PI / 180
      const viva = c.estado !== 'podado'
      const iv = viva ? orden.slice(0, k).filter(x => x.estado !== 'podado').length : 0
      const f = viva ? (iv % 2 ? 0.88 : 1) : 1.1
      out.push({ c, x: Math.round(Math.cos(a) * OVALO.rx * f), y: Math.round(Math.sin(a) * OVALO.ry * f), r: c.estado === 'estudia' ? 17 : c.estado === 'en-levy' ? 12 : 11 })
    })
  }
  return out
}

/** Generador pseudoaleatorio con semilla (mulberry32): la malla sale igual siempre. */
function semilla(s: number) {
  return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/**
 * La malla de fondo: neuronas chicas sin nombre dentro del óvalo (lejos de los órganos) y, entre ellas, dendritas a sus
 * vecinas más cercanas. Es textura de red, no dato: muy tenue.
 */
export function malla(n = 120, sem = 30): { puntos: (Punto & { r: number })[]; lineas: [number, number][] } {
  const azar = semilla(sem)
  const organos = Object.values(ORGANO)
  const puntos: (Punto & { r: number })[] = []
  let intentos = 0
  while (puntos.length < n && intentos++ < n * 40) {
    const a = azar() * Math.PI * 2, d = Math.sqrt(azar())
    const p = { x: Math.cos(a) * OVALO.rx * 1.08 * d, y: Math.sin(a) * OVALO.ry * 1.08 * d }
    if (organos.some(o => Math.hypot(o.x - p.x, o.y - p.y) < (o.id === 'foco' ? 230 : 140))) continue
    if (puntos.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 58)) continue
    puntos.push({ x: Math.round(p.x), y: Math.round(p.y), r: 2 + azar() * 2.6 })
  }
  const lineas: [number, number][] = []
  const ya = new Set<string>()
  puntos.forEach((p, i) => {
    const cerca = puntos.map((q, j) => ({ j, d: Math.hypot(q.x - p.x, q.y - p.y) })).filter(x => x.j !== i).sort((a, b) => a.d - b.d).slice(0, 2)
    for (const { j, d } of cerca) {
      if (d > 190) continue
      const k = i < j ? `${i}-${j}` : `${j}-${i}`
      if (!ya.has(k)) { ya.add(k); lineas.push([i, j]) }
    }
  })
  return { puntos, lineas }
}

/** Una dendrita curva (sinapsis) de una neurona a un órgano, que termina en el borde del órgano. */
export function sinapsis(a: Punto, b: Punto, rb: number, curva = 0.12): string {
  const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1
  const c = { x: (a.x + b.x) / 2 - dy / l * curva * l, y: (a.y + b.y) / 2 + dx / l * curva * l }
  const vx = c.x - b.x, vy = c.y - b.y, lv = Math.hypot(vx, vy) || 1
  const fin = { x: b.x + vx / lv * rb, y: b.y + vy / lv * rb }
  const r = (n: number) => Math.round(n)
  return `M ${r(a.x)} ${r(a.y)} Q ${r(c.x)} ${r(c.y)} ${r(fin.x)} ${r(fin.y)}`
}

/** El muñón de una sinapsis podada: un tramo corto hacia su órgano que no llega (se ve cortada). */
export function munon(a: Punto, b: Punto, largo = 54): string {
  const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1
  const r = (n: number) => Math.round(n)
  return `M ${r(a.x + dx / l * 14)} ${r(a.y + dy / l * 14)} L ${r(a.x + dx / l * largo)} ${r(a.y + dy / l * largo)}`
}

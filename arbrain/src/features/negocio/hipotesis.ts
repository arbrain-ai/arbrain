/**
 * El modelo vivo del negocio (4 dic 2026): el cuello actual, las hipótesis de qué perilla mueve qué y las decisiones de
 * Daniel que siguen abiertas. Fuente ÚNICA: `project/mi-negocio/hipotesis.json` (lo edita Levy; `negocio_snapshot.py` lo
 * proyecta en `.claude/negocio.md`). Los nombres de las etapas salen de `embudo.json`, con la MISMA regla que el snapshot
 * (`nombre_etapa`): «Tu show · Adquisición», nunca «Tu show · Tu show».
 *
 * Lo leen la API `/api/negocio/hipotesis` y la fuente `hipotesis` de las islas del lienzo (mapa v22). Sin texto copiado:
 * lo que falta o no cumple se dice (`avisos`), nunca se inventa. Puro (tests/canvas/islas-v22.test.ts).
 */

export const ESQUEMA_HIPOTESIS = 'arbrain.hipotesis/v1'
export const RUTA_HIPOTESIS = '.claude/memory/project/mi-negocio/hipotesis.json'
export const ESTADOS_HIPOTESIS = ['sin probar', 'probada', 'refutada'] as const
export type EstadoHipotesis = (typeof ESTADOS_HIPOTESIS)[number]

export interface CuelloVivo { etapa: string; nombre: string; texto: string; fecha: string | null; evidencia: string | null }
export interface HipotesisViva {
  id: string; perilla: string; mueve: string; perillaNombre: string; mueveNombre: string; texto: string
  /** null = el archivo trae un estado que no es «sin probar», «probada» ni «refutada» (se dice, no se adivina). */
  estado: EstadoHipotesis | null; fecha: string | null; evidencia: string | null
}
export interface OpcionAbierta { id: string; nombre: string; texto: string | null }
export interface DecisionAbierta {
  id: string; pregunta: string; estado: 'abierta' | 'decidida'; elegida: string | null; fecha: string | null
  cita: string | null; filtro: string | null
  /** Puede ir vacía: una decisión abierta sin caminos escritos todavía (nunca se rellenan). */
  opciones: OpcionAbierta[]; evidencia: string | null
}
export interface ModeloNegocio {
  cuello: CuelloVivo | null
  hipotesis: HipotesisViva[]
  abiertas: DecisionAbierta[]
  /** Lo que no cuadra entre los dos archivos (p. ej. embudo.json marca otro cuello), en palabras. */
  avisos: string[]
}
export type RespuestaHipotesis =
  | { activo: false }
  | { activo: true; ruta: string; modelo: ModeloNegocio | null; errores?: string[] }

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const txt = (x: unknown, max = 600) => (typeof x === 'string' && x.trim() && x.length <= max ? x.trim() : null)
const fecha = (x: unknown) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null)

interface EtapaMin { id: string; embudo?: string; etapa?: string; nombre?: string; cuello?: { es?: boolean } }

/** El nombre de una etapa como lo escribe `negocio_snapshot.py › nombre_etapa`; «meta» = la meta; sin match, el id. */
export function nombreEtapa(embudo: unknown, id: string): string {
  if (id === 'meta') return 'la meta'
  const e = obj(embudo) ? embudo : {}
  const etapas = (Array.isArray(e.etapas) ? e.etapas : []).filter(obj) as unknown as EtapaMin[]
  const et = etapas.find(x => x.id === id)
  if (!et) return id
  const embudos = (Array.isArray(e.embudos) ? e.embudos : []).filter(obj) as Array<{ id?: string; nombre?: string }>
  const emb = embudos.find(b => b.id === et.embudo)?.nombre ?? ''
  const nom = et.nombre ?? et.etapa ?? et.id
  const rotulo = nom === emb ? (et.etapa ?? nom) : nom
  return emb ? `${emb} · ${rotulo}` : nom
}

/** El cuello que marca `embudo.json` (`cuello.es`), si hay uno. */
function cuelloDelEmbudo(embudo: unknown): string | null {
  const e = obj(embudo) ? embudo : {}
  const et = (Array.isArray(e.etapas) ? e.etapas : []).filter(obj).find(x => obj(x.cuello) && x.cuello.es === true)
  return et && typeof et.id === 'string' ? et.id : null
}

/** Lee `hipotesis.json` (y los nombres de `embudo.json`). Lo que no es del esquema, error; un renglón roto, aviso. */
export function leerModelo(hip: unknown, embudo: unknown): { ok: true; modelo: ModeloNegocio } | { ok: false; errores: string[] } {
  if (!obj(hip)) return { ok: false, errores: ['El archivo de hipótesis no es un objeto JSON.'] }
  if (hip.esquema !== ESQUEMA_HIPOTESIS) return { ok: false, errores: [`«esquema» debe ser «${ESQUEMA_HIPOTESIS}».`] }
  const avisos: string[] = []
  const c = obj(hip.cuello) ? hip.cuello : null
  let cuello: CuelloVivo | null = null
  if (c && txt(c.etapa, 80) && txt(c.texto)) {
    cuello = { etapa: txt(c.etapa, 80)!, nombre: nombreEtapa(embudo, txt(c.etapa, 80)!), texto: txt(c.texto)!, fecha: fecha(c.fecha), evidencia: txt(c.evidencia) }
    const delEmbudo = cuelloDelEmbudo(embudo)
    if (delEmbudo && delEmbudo !== cuello.etapa) avisos.push(`embudo.json marca otro cuello: ${nombreEtapa(embudo, delEmbudo)}.`)
  } else if (c) avisos.push('El cuello necesita «etapa» y «texto».')

  const hipotesis: HipotesisViva[] = []
  for (const [i, h] of (Array.isArray(hip.hipotesis) ? hip.hipotesis : []).entries()) {
    if (!obj(h) || !txt(h.perilla, 80) || !txt(h.mueve, 80) || !txt(h.texto)) { avisos.push(`Hipótesis ${i + 1}: necesita «perilla», «mueve» y «texto».`); continue }
    const est = (ESTADOS_HIPOTESIS as readonly unknown[]).includes(h.estado) ? h.estado as EstadoHipotesis : null
    if (!est) avisos.push(`Hipótesis ${i + 1}: estado inválido «${String(h.estado)}».`)
    const perilla = txt(h.perilla, 80)!, mueve = txt(h.mueve, 80)!
    hipotesis.push({ id: txt(h.id, 80) ?? `h${i + 1}`, perilla, mueve, perillaNombre: nombreEtapa(embudo, perilla), mueveNombre: nombreEtapa(embudo, mueve),
      texto: txt(h.texto)!, estado: est, fecha: fecha(h.fecha), evidencia: txt(h.evidencia) })
  }

  const abiertas: DecisionAbierta[] = []
  for (const [i, a] of (Array.isArray(hip.abiertas) ? hip.abiertas : []).entries()) {
    const opciones = obj(a) && Array.isArray(a.opciones)
      ? a.opciones.filter(obj).filter(o => txt(o.nombre, 80)).map((o, j) => ({ id: txt(o.id, 80) ?? `o${j + 1}`, nombre: txt(o.nombre, 80)!, texto: txt(o.texto, 300) })).slice(0, 8)
      : []
    // Una decisión abierta sin opciones es válida (6 dic): la pregunta existe y sus caminos aún no se escriben; no se inventan.
    if (!obj(a) || !txt(a.pregunta, 200)) { avisos.push(`Decisión abierta ${i + 1}: necesita «pregunta».`); continue }
    const elegida = txt(a.elegida, 80)
    // «decidida» solo cuenta con una opción elegida que exista: si no, sigue abierta (nunca se da por firmada).
    const decidida = a.estado === 'decidida' && !!elegida && opciones.some(o => o.id === elegida)
    if (a.estado === 'decidida' && !decidida) avisos.push(`Decisión abierta ${i + 1}: «decidida» sin una opción elegida válida; se muestra abierta.`)
    abiertas.push({ id: txt(a.id, 80) ?? `d${i + 1}`, pregunta: txt(a.pregunta, 200)!, estado: decidida ? 'decidida' : 'abierta', elegida: decidida ? elegida : null,
      fecha: fecha(a.fecha), cita: txt(a.cita, 300), filtro: txt(a.filtro, 300), opciones, evidencia: txt(a.evidencia) })
  }
  return { ok: true, modelo: { cuello, hipotesis, abiertas, avisos } }
}

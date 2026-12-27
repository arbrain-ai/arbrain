import { z } from 'zod'
import type { Corte } from './altas-video'

export const ejes = ['views_7d', 'views_28d', 'subs_netos_por_1k_28d'] as const
export type Eje = typeof ejes[number]
const banda = z.tuple([z.number(), z.number(), z.number()]).refine(([a, b, c]) => a <= b && b <= c)
const vistas = banda.refine(xs => xs.every(x => Number.isSafeInteger(x) && x >= 0))
export const prediccion = z.strictObject({
  video: z.string().regex(/^[\w-]{11}$/),
  views_7d: vistas, views_28d: vistas, subs_netos_por_1k_28d: banda,
})
export type Prediccion = z.infer<typeof prediccion>
type Valores = Record<Eje, number | null>
export type Previa = Prediccion & { registrado: string; base: Valores }
export type VentanaYT = {
  video_id: string; publicado: string; duracion_s: number | null; ventana: '7d' | '28d'
  desde: string; hasta: string | null; completa: number; actualizado: string
  vistas: number | null; subs_ganados: number | null; subs_perdidos: number | null
  retencion_30s: number | null
}

const pt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' })
const dia = (ms: number) => pt.format(ms)
const primero = '2026-12-17', ultimo = '2027-01-03'
// El catálogo antiguo usa timestamptz de PostgreSQL. Nunca asumir el huso local.
const fechaConZona = z.iso.datetime({ offset: true })
export function instante(s: string | null | undefined) {
  if (typeof s !== 'string') return NaN
  const iso = s.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')
  return fechaConZona.safeParse(iso).success ? Date.parse(iso) : NaN
}
const cuenta = (n: number | null) => n !== null && Number.isSafeInteger(n) && n >= 0 ? n : null

// Una fila parcial identifica al video aunque aún no se pueda calificar.
// Comprobar también el intervalo guardado evita aceptar acumulados mal etiquetados.
export function videosDe(filas: VentanaYT[], ahora: number) {
  const videos = new Map<string, { video: string; publicado: number; real: Valores; retencion: number | null }>()
  for (const fila of filas) {
    const { video_id: video, ventana } = fila
    const publicado = instante(fila.publicado), leido = instante(fila.actualizado)
    if (!(publicado <= ahora) || !(Number.isInteger(fila.duracion_s) && fila.duracion_s! >= 180)) continue
    const v = videos.get(video) ?? { video, publicado, real: { views_7d: null, views_28d: null, subs_netos_por_1k_28d: null }, retencion: null }
    if (v.publicado !== publicado) throw new Error('Publicación inconsistente')
    videos.set(video, v)
    const desde = dia(publicado)
    const hasta = new Date(Date.parse(desde) + (ventana === '7d' ? 6 : 27) * 86400000).toISOString().slice(0, 10)
    if (fila.completa !== 1 || fila.desde !== desde || fila.hasta !== hasta || !(leido <= ahora) || dia(leido) <= hasta) continue
    const vistas = cuenta(fila.vistas)
    if (ventana === '7d') v.real.views_7d = vistas
    if (ventana === '28d') {
      v.real.views_28d = vistas
      const mas = cuenta(fila.subs_ganados), menos = cuenta(fila.subs_perdidos)
      if (vistas && mas !== null && menos !== null) v.real.subs_netos_por_1k_28d = (mas - menos) * 1000 / vistas
      v.retencion = Number.isFinite(fila.retencion_30s) ? fila.retencion_30s : null
    }
  }
  return [...videos.values()].sort((a, b) => a.publicado - b.publicado || a.video.localeCompare(b.video))
}

type Videos = ReturnType<typeof videosDe>
export function faltantesDe(videos: Videos) {
  return ejes.map(eje => {
    const diez = referencia(videos, eje)
    return { eje, faltan: 10 - diez.length, huecos: diez.filter(v => v.real[eje] === null).map(v => v.video) }
  })
}

function referencia(videos: Videos, eje: Eje) {
  // Elegir por edad antes de mirar los datos. Un estreno reciente no pudo
  // completar 28 días. Una laguna en un video ya elegible sí invalida B0.
  const dias = eje === 'views_7d' ? 7 : 28
  const limite = Date.parse(primero) - dias * 86400000
  return videos.filter(v => Date.parse(dia(v.publicado)) <= limite).slice(-10)
}

export function baseDe(videos: Videos) {
  function mediana(eje: Eje) {
    const diez = referencia(videos, eje)
    const xs = diez.map(v => v.real[eje]).filter((n): n is number => n !== null).sort((a, b) => a - b)
    return xs.length === 10 ? (xs[4] + xs[5]) / 2 : null
  }
  return { views_7d: mediana('views_7d'), views_28d: mediana('views_28d'), subs_netos_por_1k_28d: mediana('subs_netos_por_1k_28d') }
}

export function admitePrevias(videos: Videos, ahora: Date) {
  return dia(+ahora) <= ultimo && cohorte(videos).length < 9
}

export function congelar(datos: Prediccion, videos: Videos, ahora: Date): Previa | null {
  const base = baseDe(videos)
  if (!admitePrevias(videos, ahora) || videos.some(v => v.video === datos.video) || ejes.some(e => base[e] === null)) return null
  return { ...datos, base, registrado: ahora.toISOString() }
}

// La adquisición es solo un piso. Una orden sin video no se redistribuye.
export function piso(corte: Corte | null, video: string, publicado: number) {
  const fin = publicado + 28 * 86400000
  if (!corte || !Array.isArray(corte.orders) || corte.orders.length !== corte.paidOrderCount ||
      !(instante(corte.creationCutoff) >= fin)) return null
  const ficha = corte.catalog.find(v => v.video_id === video)
  if (!ficha?.link_slug || !ficha.published_at || instante(ficha.published_at) !== publicado ||
      corte.catalog.filter(v => v.link_slug === ficha.link_slug).length !== 1) return null
  let altas = 0
  for (const o of corte.orders) {
    if (o.kind !== 'new' || o.billingReason !== 'subscription_create' || o.videoId !== video) continue
    const cuando = instante(o.createdAt)
    if (!Number.isFinite(cuando)) return null
    if (cuando >= publicado && cuando < fin) altas++
  }
  return altas
}

export function cohorte(videos: Videos) {
  return videos.filter(v => dia(v.publicado) >= primero && dia(v.publicado) <= ultimo).slice(0, 9)
}

export function evaluar(videos: Videos, previas: Previa[], corte: Corte | null) {
  const muestra = cohorte(videos)
  const casos = muestra.map(v => {
    const antes = previas.filter(p => p.video === v.video && instante(p.registrado) < v.publicado)
      .sort((a, b) => instante(b.registrado) - instante(a.registrado))[0] ?? null
    return { ...v, antes, altas: piso(corte, v.video, v.publicado) }
  })
  const resumen = ejes.map(eje => {
    let n = 0, cubiertos = 0, gana = 0, error = 0, referencia = 0, sinLog = 0
    for (const { real, antes } of casos) {
      const valor = real[eje], base = antes?.base[eje]
      if (!antes || valor === null || base == null) continue
      const [min, medio, max] = antes[eje]
      // Los netos pueden ser negativos. No truncarlos ni cambiar la escala del protocolo.
      if (Math.min(valor, base, medio) <= -1) { sinLog++; continue }
      const distancia = (x: number) => Math.abs(Math.log1p(x) - Math.log1p(valor))
      const a = distancia(medio), b = distancia(base)
      error += a
      referencia += b
      if (a < b) gana++
      if (min <= valor && valor <= max) cubiertos++
      n++
    }
    const habilidad = referencia > 0 ? 1 - error / referencia : null
    const veredicto = n < 9 ? null : error < referencia && gana >= 7 ? 'libro' : 'base_igual_o_mejor'
    return { eje, n, gana, cubiertos, sinLog, logMAE: n ? error / n : null, logBase: n ? referencia / n : null,
      habilidad, veredicto, estrecho: n === 9 ? cubiertos <= 5 : null }
  })
  return { casos, resumen, soloBase: resumen.slice(0, 2).every(r => r.veredicto === 'base_igual_o_mejor') }
}

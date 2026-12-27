import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { instante } from './piloto'

const fechaISO = z.iso.datetime({ offset: true })
// Proyección mínima. Revalidar también los cortes escritos antes de la guarda temporal.
const esquema = z.object({
  creationCutoff: fechaISO, paidOrderCount: z.int().nonnegative(),
  catalog: z.array(z.object({ video_id: z.string(), title: z.string().nullish(), link_slug: z.string().nullish(), published_at: z.string().nullish() })),
  orders: z.array(z.object({
    id: z.string().optional(), createdAt: fechaISO, videoId: z.string().nullable(), kind: z.string(), billingReason: z.string(),
    currency: z.string(), retainedCents: z.int(),
  })),
}).refine(l => l.orders.length === l.paidOrderCount &&
  new Set(l.orders.flatMap(o => o.id ? [o.id] : [])).size === l.orders.filter(o => o.id).length &&
  new Set(l.catalog.map(v => v.video_id)).size === l.catalog.length)

export type Corte = z.infer<typeof esquema>
export async function cortePolar(raiz: string | null) {
  if (!raiz) return null
  try {
    const raw = await readFile(join(raiz, 'arbrain/server/store/sales-reconciliation/ledger.json'), 'utf8')
    return esquema.parse(JSON.parse(raw))
  } catch { return null }
}

const mx = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' })
export function altasPorVideo(corte: Corte, dias: number | null) {
  const fin = mx.format(Date.parse(corte.creationCutoff))
  const desde = dias === null ? '' : new Date(Date.parse(fin) - dias * 86400000).toISOString().slice(0, 10)
  const catalogo = new Map(corte.catalog.map(v => [v.video_id, v]))
  const por = new Map<string, { video_id: string; title: string; total_payments: number; total_revenue_cents: number }>()
  let sinVideo = 0
  for (const o of corte.orders) {
    if (o.kind !== 'new' || o.billingReason !== 'subscription_create' || o.currency !== 'USD') continue
    const fecha = Date.parse(o.createdAt)
    const dia = mx.format(fecha)
    if (dia < desde || dia >= fin) continue
    const video = o.videoId && catalogo.get(o.videoId)
    if (!video || !(instante(video.published_at) <= fecha)) {
      sinVideo++
      continue
    }
    const r = por.get(video.video_id) ?? { video_id: video.video_id, title: video.title || video.video_id, total_payments: 0, total_revenue_cents: 0 }
    r.total_payments++
    r.total_revenue_cents += o.retainedCents
    por.set(video.video_id, r)
  }
  return { desde, finExclusivo: fin, sinVideo, videos: [...por.values()].sort((a, b) => b.total_revenue_cents - a.total_revenue_cents) }
}

import type { createSFClient } from '@/lib/supabase/sf-client'
import { altasPorVideo, type Corte } from './altas-video'

type Cliente = ReturnType<typeof createSFClient>
type Fila = Record<string, unknown>
const numero = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null
const texto = (v: unknown) => typeof v === 'string' && v ? v : null

// Agotar la consulta en orden estable. Un lote fallido invalida solo esa serie.
async function serie(sf: Cliente, tabla: string, campos: string, clave: string): Promise<Fila[] | null> {
  const filas: Fila[] = []
  try {
    for (let i = 0; ; i += 1000) {
      const { data, error } = await sf.from(tabla).select(campos).order(clave).range(i, i + 999)
      if (error || !data) return null
      filas.push(...data as unknown as Fila[])
      if (data.length < 1000) return filas
    }
  } catch { return null }
}

export async function historialVideos(sf: Cliente, corte: Corte | null, dias: number) {
  const [videos, enlaces, trafico] = await Promise.all([
    serie(sf, 'youtube_videos', 'video_id,title,link_slug,views,avg_view_percentage,subscribers_gained,ml_features', 'video_id'),
    serie(sf, 'tracked_links', 'slug,click_count', 'slug'),
    serie(sf, 'daily_video_attribution', 'video_id,date,funnel_visits,funnel_payments,funnel_revenue_cents', 'id'),
  ])
  return separarVideos(corte, dias, videos, enlaces, trafico)
}

export function separarVideos(corte: Corte | null, dias: number, videos: Fila[] | null, enlaces: Fila[] | null, trafico: Fila[] | null) {
  const altas = corte && altasPorVideo(corte, dias)
  const todas = corte && altasPorVideo(corte, null)
  const catalogo = new Map(videos?.map(v => [String(v.video_id), v]))
  const clics = new Map(enlaces?.map(v => [v.slug, numero(v.click_count)]))
  const acumulado = new Map(todas?.videos.map(v => [v.video_id, v]))
  const ids = new Set([...acumulado.keys(), ...catalogo.keys()])
  const visitas = new Map<string, number>()
  const ventana = new Map<string, number>()
  const verificaciones = new Map<string, number>()
  const importesAntiguos = new Map<string, number>()
  function sumar(m: Map<string, number>, id: string, valor: unknown) {
    const n = numero(valor)
    if (n !== null) m.set(id, (m.get(id) ?? 0) + n)
  }
  for (const fila of trafico ?? []) {
    const id = String(fila.video_id)
    const fecha = String(fila.date)
    ids.add(id)
    sumar(visitas, id, fila.funnel_visits)
    if (altas && fecha >= altas.desde && fecha < altas.finExclusivo) sumar(ventana, id, fila.funnel_visits)
    // Desde el cambio de septiembre los ceros de estas columnas son marcadores.
    if (fecha < '2026-09-07') {
      sumar(verificaciones, id, fila.funnel_payments)
      sumar(importesAntiguos, id, fila.funnel_revenue_cents)
    }
  }
  const historico = [...ids].map(video_id => {
    const v = catalogo.get(video_id)
    const f = (v?.ml_features ?? {}) as Fila
    const alta = acumulado.get(video_id)
    return {
      video_id, title: texto(v?.title) ?? alta?.title ?? video_id,
      views: numero(v?.views), link_clicks: clics.get(v?.link_slug) ?? null,
      avg_view_percentage: numero(v?.avg_view_percentage), subscribers_gained: numero(v?.subscribers_gained),
      category: texto(f.category), cta_strength: numero(f.cta_strength), avatar_alignment: numero(f.avatar_alignment),
      hook_quality: numero(f.hook_quality), value_density: numero(f.value_density), emotional_arc: texto(f.emotional_arc),
      tools_demonstrated: f.tools_demonstrated ?? null, transformation_promise: texto(f.transformation_promise),
      total_visits: visitas.get(video_id) ?? null, total_payments: alta?.total_payments ?? null,
      total_revenue_cents: alta?.total_revenue_cents ?? null, conversion_rate: null,
      legacy_verifications: verificaciones.get(video_id) ?? null,
      legacy_revenue_cents: importesAntiguos.get(video_id) ?? null,
    }
  })
  return {
    videoConversion: videos || trafico || corte ? historico : null,
    videoWindow: altas?.videos ?? null,
    videoUnassigned: altas?.sinVideo ?? null,
    videoCutoff: altas?.finExclusivo ?? null,
    videoLegacyStatus: 'obsolete' as const,
    attributionData: altas?.videos.map(v => ({
      source: v.video_id, source_label: v.title, conversions: v.total_payments,
      revenue_cents: v.total_revenue_cents, clicks: ventana.get(v.video_id) ?? null,
    })) ?? null,
  }
}

export type VideoHistorico = NonNullable<ReturnType<typeof separarVideos>['videoConversion']>[number]

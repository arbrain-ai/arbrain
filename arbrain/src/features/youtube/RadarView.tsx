'use client'

// RADAR — el espejo del contenido (rediseño 11 jul 2026, doctrina AI-first).
// Responde DOS preguntas del dueño: ¿cómo rinde mi contenido (en altas atribuidas)?
// y ¿qué se mueve afuera (competencia)? Cero botones de acción: las acciones
// se piden hablando con Levy. Sin señal = "sin dato", nunca un placeholder.

import { useCallback, useEffect, useState } from 'react'
import {
  Target, RefreshCw, Loader2,
  TrendingUp, Lightbulb, Radar as RadarIcon,
} from 'lucide-react'
import { esEdicionCliente } from '@/lib/edicion'
import { useDirecto, useModoDirecto } from '@/shared/stores/modo-directo-store'
import { cacheSnapshot, getCachedSnapshot } from '@/lib/local-first'
import { IntelFeed, VideoCard, OpportunityCard, type IntelData } from './intel-cards'

// ─── Types ──────────────────────────────────────────────────────────────────

interface VideoRow {
  video_id: string
  video_title: string
  yt_views: number | null
  retention_pct: number | null
  link_clicks: number | null
  funnel_payments: number | null
  funnel_revenue_cents: number | null
  legacy_verifications: number | null
  legacy_revenue_cents: number | null
}

interface BusinessResp {
  topVideos?: VideoRow[]
  attributionStatus?: string
  videoCutoff?: string | null
  videosUpdatedAt?: string | null
  latestBilling?: { mrr_cents?: number; active_subs?: number; date?: string } | null
  northStarCents?: number | null
  error?: string
}

const usd = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const pct = (n: number) => `${(n * 100).toFixed(1)}%`
const num = (n: number) => n.toLocaleString('en-US')

function relDate(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const days = Math.floor((Date.now() - d.getTime()) / 86400000)
  if (days <= 0) return 'hoy'
  if (days === 1) return 'ayer'
  return `hace ${days}d`
}

// ─── View ───────────────────────────────────────────────────────────────────

export function RadarView() {
  const directo = useDirecto()
  const confirmado = useModoDirecto(s => s.confirmado && !s.error)
  if (esEdicionCliente() || directo || !confirmado) return <p>Radar privado oculto.</p>
  return <RadarPrivado />
}

function RadarPrivado() {
  const [biz, setBiz] = useState<BusinessResp | null>(null)
  const [intel, setIntel] = useState<IntelData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showTrending, setShowTrending] = useState(true)
  const [showOpps, setShowOpps] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [bizResult, intelResult] = await Promise.allSettled([
      fetch('/api/analytics/business', { cache: 'no-store' }).then(async res => {
        const json = (await res.json()) as BusinessResp
        if (!res.ok || json.error) throw new Error(json.error || `HTTP ${res.status}`)
        return json
      }),
      fetch('/api/analytics/intel', { cache: 'no-store' }).then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return (await res.json()) as IntelData
      }),
    ])

    if (bizResult.status === 'fulfilled') {
      setBiz(bizResult.value)
      cacheSnapshot('dashboard', 'radar:business:polar', bizResult.value).catch(() => {})
    } else {
      const cached = await getCachedSnapshot<BusinessResp>('radar:business:polar').catch(() => null)
      if (cached) setBiz(cached)
      else setError(String(bizResult.reason?.message ?? bizResult.reason))
    }

    if (intelResult.status === 'fulfilled') {
      setIntel(intelResult.value)
      cacheSnapshot('intel', 'radar:intel', intelResult.value).catch(() => {})
    } else {
      const cached = await getCachedSnapshot<IntelData>('radar:intel').catch(() => null)
      if (cached) setIntel(cached)
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    // Stale-while-revalidate: pinta snapshots cacheados al instante, refresca en background.
    Promise.all([
      getCachedSnapshot<BusinessResp>('radar:business:polar').catch(() => null),
      getCachedSnapshot<IntelData>('radar:intel').catch(() => null),
    ]).then(([b, i]) => {
      if (!active) return
      if (b) setBiz(b)
      if (i) setIntel(i)
      if (b || i) setLoading(false)
    }).finally(() => { if (active) load() })
    const interval = setInterval(load, 5 * 60 * 1000)
    return () => { active = false; clearInterval(interval) }
  }, [load])

  const videos = [...(biz?.topVideos ?? [])].sort((a,b) => (b.funnel_payments ?? -1) - (a.funnel_payments ?? -1))
  const billing = biz?.latestBilling ?? null
  const mrr = billing?.mrr_cents != null ? billing.mrr_cents / 100 : null
  const arr = mrr != null ? mrr * 12 : null
  const billingFreshness = relDate(billing?.date)
  const northStar = biz?.northStarCents != null ? biz.northStarCents / 100 : null
  const progress = northStar && mrr != null ? Math.min(1, mrr / northStar) : null
  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pt-6 pb-28 md:px-8">
        {/* Header */}
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Radar</h1>
            <p className="mt-1 text-sm text-muted">
              Altas atribuidas al contenido y señales de la competencia.
            </p>
          </div>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg border border-border-subtle bg-card px-3 py-2 text-xs text-muted transition-colors hover:text-foreground disabled:opacity-50"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Actualizar
          </button>
        </div>

        {error && (
          <div className="mb-6 rounded-xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-error">
            {error}
          </div>
        )}

        {/* North Star */}
        <div className="mb-6 rounded-2xl border border-border-subtle bg-card p-5">
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-muted">
            <Target size={14} /> North Star · MRR
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            {mrr != null ? (
              <span className="text-4xl font-bold text-foreground">{usd(mrr)}</span>
            ) : (
              <span className="text-2xl font-bold text-muted">sin dato de billing</span>
            )}
            {mrr != null && northStar != null && progress != null ? (
              <span className="text-sm text-muted">/ meta {usd(northStar)} ({pct(progress)})</span>
            ) : mrr != null ? (
              <span className="text-sm text-muted">meta sin configurar — pídesela a Levy</span>
            ) : null}
            {mrr != null && (
              <span className="ml-auto text-sm text-muted">
                ARR {usd(arr ?? 0)} · {billing?.active_subs == null ? 'Sin dato' : num(billing.active_subs)} subs
                {billingFreshness && billingFreshness !== 'hoy' && <span className="text-muted/70" title="Fecha del último snapshot de billing (polar-sync)"> · snapshot {billingFreshness}</span>}
              </span>
            )}
          </div>
          {progress != null && (
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-card-hover">
              <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${progress * 100}%` }} />
            </div>
          )}
        </div>

        <section className="mb-4 rounded-2xl border border-border-subtle bg-card">
          <header className="border-b border-border-subtle px-5 py-3">
            <h2 className="text-sm font-semibold">Videos por altas atribuidas · Histórico</h2>
            <p className="text-xs text-muted">{biz?.videoCutoff ? 'Polar USD · días cerrados antes del ' + biz.videoCutoff : 'Polar sin corte verificable'}.
              {' '}Vistas y clics acumulados. SQL y conversión sin medición comparable.</p>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead><tr>{['Video','Vistas','Retención','Clics','Altas','Retenido USD','Verificaciones antiguas'].map(t =>
                <th key={t} className="px-3 py-2 first:text-left">{t}</th>)}</tr></thead>
              <tbody>{videos.map(v => <tr key={v.video_id} className="border-t border-border-subtle">
                <th className="px-3 py-2 text-left font-normal">{v.video_title}</th>
                <td className="px-3">{v.yt_views == null ? 'Sin dato' : num(v.yt_views)}</td>
                <td className="px-3">{v.retention_pct == null ? 'Sin dato' : v.retention_pct.toFixed(1) + '%'}</td>
                <td className="px-3">{v.link_clicks == null ? 'Sin dato' : num(v.link_clicks)}</td>
                <td className="px-3">{v.funnel_payments ?? 'Sin dato'}</td>
                <td className="px-3">{v.funnel_revenue_cents == null ? 'Sin dato' : usd(v.funnel_revenue_cents / 100)}</td>
                <td className="px-3 text-muted">{v.legacy_verifications ?? 'Sin dato'}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {!videos.length && <p className="p-4 text-xs">{loading ? 'Leyendo histórico…' : 'Sin datos por video.'}</p>}
          <p className="px-5 py-3 text-xs text-muted">Verificaciones de acceso anteriores al 7 sep 2026 · Señal obsoleta, excluida de altas e ingresos.</p>
        </section>
        <p className="mb-8 text-sm text-muted">
          <a href="/bi" className="underline">Ver altas atribuidas por video en BI</a> · Polar confirma las altas. La cobertura es parcial.
        </p>

        {/* ── Afuera: intel de competencia ── */}
        <div className="mb-4 flex items-center gap-3">
          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary/12 border border-primary/30">
            <RadarIcon size={15} className="text-primary" strokeWidth={1.8} />
          </span>
          <div>
            <h2 className="text-lg font-bold tracking-tight text-foreground leading-none">Afuera</h2>
            <p className="text-[11px] text-muted mt-0.5">Señales de la competencia</p>
          </div>
          {intel?.summary && (
            <div className="ml-auto flex items-center gap-4 text-[10px] text-muted/80 font-medium tabular-nums">
              <span><span className="text-foreground/85 font-bold">{intel.summary.total_videos}</span> videos</span>
              <span><span className="text-foreground/85 font-bold">{intel.summary.total_channels}</span> canales</span>
              <span className={intel.summary.new_last_24h > 0 ? 'text-success font-semibold' : ''}><span className="font-bold">{intel.summary.new_last_24h}</span> nuevos 24h</span>
              {intel.summary.high_velocity > 0 && <span className="text-gold font-semibold"><span className="font-bold">{intel.summary.high_velocity}</span> alta velocidad</span>}
            </div>
          )}
        </div>

        {!intel ? (
          <div className="rounded-xl border border-border-subtle bg-card p-8 text-center text-muted text-sm">
            {loading ? <Loader2 size={18} className="animate-spin inline" /> : 'Sin datos de intel.'}
          </div>
        ) : (
          <div className="space-y-5">
            {intel.trending.length > 0 && (
              <div>
                <button
                  onClick={() => setShowTrending(!showTrending)}
                  className="flex w-full items-center gap-2 mb-2"
                >
                  <TrendingUp size={13} className="text-gold" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gold">Trending ahora</span>
                  <span className="text-[10px] text-muted/80 tabular-nums">{intel.trending.length}</span>
                  <div className="flex-1 h-px bg-card-hover" />
                  <span className="text-[10px] text-muted/60">{showTrending ? 'ocultar' : 'ver'}</span>
                </button>
                {showTrending && (
                  <div className="space-y-2">
                    {intel.trending.slice(0, 3).map(video => <VideoCard key={video.id} video={video} />)}
                  </div>
                )}
              </div>
            )}

            <IntelFeed data={intel} />

            {intel.opportunities.length > 0 && (
              <div>
                <button
                  onClick={() => setShowOpps(!showOpps)}
                  className="flex w-full items-center gap-2 mb-2"
                >
                  <Lightbulb size={13} className="text-primary" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">Oportunidades ML · Histórico del modelo retirado</span>
                  <span className="text-[10px] text-muted/80 tabular-nums">{intel.opportunities.length}</span>
                  <div className="flex-1 h-px bg-card-hover" />
                  <span className="text-[10px] text-muted/60">{showOpps ? 'ocultar' : 'ver'}</span>
                </button>
                {showOpps && (
                  <div className="space-y-2">
                    {intel.opportunities.slice(0, 12).map(video => <OpportunityCard key={video.id} video={video} />)}
                    <p className="text-[11px] text-muted px-1">
                      Verifica la demanda reciente antes de elegir una idea. Las estimaciones de este archivo están obsoletas.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

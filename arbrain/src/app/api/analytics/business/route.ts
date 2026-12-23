import { modoPrivado } from '@/features/negocio/privado-servidor'
import { historialVideos } from '@/features/negocio/videos-historicos'
import { cortePolar } from '@/features/negocio/altas-video'
import { raizCerebro } from '@/lib/raiz-cerebro'
import { planningOwner, planningError } from '@/lib/planning/server'
import { createSFClient } from '@/lib/supabase/sf-client'
// Compatibility for Vision. The former access-verification ranking was not sales.
export async function GET() {
 try {
  await planningOwner()
  const sf=createSFClient()
  const [metrics,goal]=await Promise.all([
   sf.from('daily_business_metrics').select('mrr_cents,active_subs,date,polar_reconciled_at').not('polar_reconciled_at','is',null).order('polar_reconciled_at',{ascending:false}).limit(1).maybeSingle(),
   sf.from('app_settings').select('value').eq('key','north_star_mrr_cents').maybeSingle(),
  ])
  if(metrics.error)throw new Error('No se pudo consultar la reconciliación de Polar.')
  const corte = await modoPrivado() ? await cortePolar(raizCerebro()) : undefined
  const historial = corte === undefined ? null : await historialVideos(sf, corte, 30)
  const topVideos = historial?.videoConversion?.map(v => ({
    video_id:v.video_id, video_title:v.title, yt_views:v.views, retention_pct:v.avg_view_percentage,
    link_clicks:v.link_clicks, funnel_payments:v.total_payments, funnel_revenue_cents:v.total_revenue_cents,
    legacy_verifications:v.legacy_verifications, legacy_revenue_cents:v.legacy_revenue_cents,
  })) ?? []
  return Response.json({latestBilling:metrics.data,topVideos,videosUpdatedAt:null,videoCutoff:historial?.videoCutoff ?? null,northStarCents:typeof goal.data?.value==='number'?goal.data.value:null,attributionStatus:corte ? 'polar' : 'unverified',attributionNotice:'Altas USD atribuidas en días cerrados. Verificaciones anteriores al 7 sep 2026 obsoletas.'},{headers:{'Cache-Control':'private, no-store'}})
 }catch(error){return planningError(error)}
}

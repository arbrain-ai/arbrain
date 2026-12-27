import test from 'node:test'
import assert from 'node:assert/strict'
import { separarVideos } from '../../src/features/negocio/videos-historicos'

const orden = {kind:'new',billingReason:'subscription_create',currency:'USD',videoId:'v',createdAt:'2026-12-16T12:00:00Z',retainedCents:120}
const orders = [orden, {...orden,createdAt:'2026-10-01T12:00:00Z'}, {...orden,kind:'renewal'},
  {...orden,currency:'EUR'}, {...orden,videoId:null}, {...orden,createdAt:'2026-12-17T06:00:00Z'}]
const corte = {creationCutoff:'2026-12-17T12:00:00Z',orders,paidOrderCount:orders.length,
  catalog:[{video_id:'v',title:'Ejemplo',published_at:'2026-08-01 08:00:00+00'}]}
const videos = [{video_id:'v',title:'Ejemplo',link_slug:'link',views:0,ml_features:{category:'tutorial',cta_strength:0}},
  {video_id:'otro',title:'Histórico sin alta',views:null,ml_features:{hook_quality:2}}]
const trafico = [
  {video_id:'v',date:'2026-09-06',funnel_visits:5,funnel_payments:97,funnel_revenue_cents:99999},
  {video_id:'v',date:'2026-09-07',funnel_visits:1,funnel_payments:25,funnel_revenue_cents:389},
  {video_id:'v',date:'2026-12-16',funnel_visits:6,funnel_payments:0,funnel_revenue_cents:0},
]
test('Radar y ML aíslan histórico, altas de la ventana y verificaciones obsoletas', () => {
  const r = separarVideos(corte,7,videos,[{slug:'link',click_count:0}],trafico)
  assert.equal(r.videoConversion?.length,2)
  const v = r.videoConversion![0]
  assert.equal(v.total_payments,2)
  assert.equal(v.total_revenue_cents,240)
  assert.equal(v.legacy_verifications,97)
  assert.equal(v.legacy_revenue_cents,99999)
  assert.equal(v.total_visits,12)
  assert.equal(v.conversion_rate,null)
  assert.equal(v.link_clicks,0)
  assert.equal(v.category,'tutorial')
  assert.equal(v.cta_strength,0)
  assert.equal(r.videoConversion![1].total_payments,null)
  assert.equal(r.videoConversion![1].hook_quality,2)
  assert.equal(r.videoWindow![0].total_payments,1)
  assert.equal(r.videoUnassigned,1)
  assert.deepEqual(r.attributionData,[{source:'v',source_label:'Ejemplo',conversions:1,revenue_cents:120,clicks:6}])
})
test('señales ausentes no borran el resto ni se presentan como cero', () => {
  const sinCorte = separarVideos(null,7,videos,null,trafico)
  assert.equal(sinCorte.videoConversion![0].total_payments,null)
  assert.equal(sinCorte.videoConversion![0].legacy_verifications,97)
  assert.equal(sinCorte.videoConversion![0].link_clicks,null)
  assert.equal(sinCorte.videoWindow,null)
  assert.equal(sinCorte.videoUnassigned,null)
  const sinTrafico = separarVideos(corte,7,null,null,null)
  assert.equal(sinTrafico.videoConversion![0].views,null)
  assert.equal(sinTrafico.attributionData![0].conversions,1)
  assert.equal(sinTrafico.attributionData![0].clicks,null)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { baseDe, congelar, evaluar, piso, prediccion, videosDe, type VentanaYT } from '../../src/features/negocio/piloto'
import { registro, escritura } from '../../src/features/negocio/libro-servidor'
import { altasPorVideo, cortePolar } from '../../src/features/negocio/altas-video'

const fecha = (d: number) => new Date(Date.UTC(2026, 11, d, 16)).toISOString()
const id = (n: number) => String(n).padStart(11, 'a')
const filas = (inicio: number, n: number) => Array.from({length:n}, (_, i) => {
  const d = inicio + i
  return ([7,28] as const).map(dias => ({
    video_id:id(d), publicado:fecha(d), duracion_s:180, ventana:dias === 7 ? '7d' : '28d',
    desde:fecha(d).slice(0,10), hasta:fecha(d+dias-1).slice(0,10), completa:1, actualizado:fecha(d+dias+3),
    vistas:d > 0 ? dias === 7 ? 200 : 500 : dias === 7 ? 100+i : 1000, subs_ganados:3, subs_perdidos:1,
    retencion_30s:null,
  } satisfies VentanaYT))
}).flat()
const antes = new Date(fecha(16))
const despues = Date.parse(fecha(80))
const historico = filas(-40,10)
const muestra = filas(17,9)
const pre = (d: number) => prediccion.parse({ video:id(d), views_7d:[100,200,300], views_28d:[400,500,600], subs_netos_por_1k_28d:[2,4,6] })
const previas = Array.from({length:9}, (_,i) => congelar(pre(i+17),videosDe(historico,+antes),antes)!)
const videos = videosDe(muestra,despues)

test('B0 por eje y ventana, sin huecos, cortos, acumulados, futuro ni divisiones por cero', () => {
  assert.deepEqual(previas[0].base,{ views_7d:104.5,views_28d:1000,subs_netos_por_1k_28d:2 })
  const recientes = filas(10, 2).map(f => f.ventana === '28d' || f.video_id === id(11) ? {...f, completa:0} : f)
  // El del día 10 completó 7 días, el del 11 aún no. Ninguno completó 28.
  assert.deepEqual(baseDe(videosDe([...historico,...recientes],despues)),
    { views_7d:105.5,views_28d:1000,subs_netos_por_1k_28d:2 })
  assert.equal(congelar(pre(17),videos,antes),null)
  for (const cambios of [{completa:0},{hasta:'2026-01-01'},{actualizado:fecha(20)},{duracion_s:179},{vistas:null},{ventana:'total'}]) {
    const f = [{...historico[0],...cambios},...historico.slice(1)] as VentanaYT[]
    assert.equal(baseDe(videosDe(f,+antes)).views_7d,null)
  }
  const cero = videosDe([{...muestra[1],vistas:0}],despues)[0]
  assert.equal(cero.real.views_28d,0)
  assert.equal(cero.real.subs_netos_por_1k_28d,null)
  assert.equal(videosDe([{...muestra[1],subs_perdidos:null}],despues)[0].real.subs_netos_por_1k_28d,null)
  assert.equal(prediccion.safeParse({...pre(17),views_7d:[3,2,1]}).success,false)
  assert.equal(prediccion.safeParse({...pre(17),registrado:fecha(1)}).success,false)
})

test('primeros nueve, última previa estricta, medición parcial sin veredicto, empate y calibración', () => {
  const tardia = {...previas[0],registrado:fecha(17)}
  const r = evaluar(videosDe(filas(17,12),despues),[...previas,tardia],null)
  assert.equal(r.casos.length,9)
  assert.equal(r.casos[0].antes,previas[0])
  assert(r.resumen.every(e => e.n===9 && e.gana===9 && e.veredicto==='libro' && e.habilidad===1))
  assert.equal(evaluar(videos,[tardia],null).resumen[0].n,0)
  assert.equal(evaluar(videos,previas.slice(1),null).resumen[1].veredicto,null)
  const empate = evaluar(videos,previas.map(p => ({...p,base:{...p.base,views_7d:200,views_28d:500}})),null)
  assert.equal(empate.soloBase,true)
  assert.equal(empate.resumen[0].habilidad,null)
  const mala = evaluar(videos,previas.map((p,i) => i<5 ? p : {...p,views_7d:[1,2,3]}),null)
  assert.equal(mala.resumen[0].estrecho,true)
  assert.equal(mala.resumen[0].veredicto,'base_igual_o_mejor')
  const negativo = evaluar(videosDe([{...muestra[1],subs_perdidos:9}],despues),previas,null)
  assert.equal(negativo.resumen[2].sinLog,1)
})

test('Polar, frontera de 28 días, corte incompleto, día civil de México y atribución sin futuro', async t => {
  const tmp = mkdtempSync(resolve('.qa-corte-'))
  t.after(() => rmSync(tmp,{recursive:true}))
  const carpeta = join(tmp,'arbrain/server/store/sales-reconciliation')
  mkdirSync(carpeta,{recursive:true})
  const orden = {kind:'new',billingReason:'subscription_create',currency:'USD',videoId:id(17),createdAt:fecha(17),retainedCents:100}
  const orders = [orden,{...orden,createdAt:fecha(16)},{...orden,createdAt:fecha(45)},{...orden,kind:'renewal'},
    {...orden,createdAt:'2026-12-18T05:59:59Z'},{...orden,createdAt:'2026-12-18T06:00:00Z'}]
  const corte = {creationCutoff:fecha(46),orders,paidOrderCount:orders.length,catalog:[{video_id:id(17),published_at:fecha(17),link_slug:"muestra"}]}
  assert.equal(piso(corte,id(17),Date.parse(fecha(17))),3)
  assert.equal(piso({...corte,creationCutoff:fecha(44)},id(17),Date.parse(fecha(17))),null)
  assert.equal(piso({...corte,catalog:[]},id(17),Date.parse(fecha(17))),null)
  assert.equal(piso({...corte,orders:[],paidOrderCount:0},id(17),Date.parse(fecha(17))),0)
  assert.equal(piso(null,id(17),Date.parse(fecha(17))),null)
  const archivo = join(carpeta,'ledger.json')
  writeFileSync(archivo,JSON.stringify({...corte,paidOrderCount:1}))
  assert.equal(await cortePolar(tmp),null)
  writeFileSync(archivo,JSON.stringify(corte))
  const valido = (await cortePolar(tmp))!
  const r = altasPorVideo({...valido,creationCutoff:fecha(18)},7)
  assert.equal(r.videos[0].total_payments,2)
  assert.equal(r.sinVideo,1)
  assert.equal(r.videos[0].total_revenue_cents,200)
})

test('libro persistente aislado por dueño, sin pisar, retrofechar ni cerrar dos veces', async t => {
  const tmp = mkdtempSync(resolve('.qa-libro-'))
  t.after(() => rmSync(tmp,{recursive:true}))
  const clave = crypto.randomUUID()
  const entrada = {accion:'abrir', id:clave,decision:'A',terreno:'B',prueba:'C',pronostico:'D',base:'E',fuente:'F',refutacion:'G',cierre:'2026-12-17'}
  const abrir = escritura.parse(entrada)
  const cerrar = escritura.parse({accion:'cerrar',id:clave,observado:'H',evidencia:'I',aprendizaje:'J'})
  assert.equal(escritura.safeParse({...entrada,creada:fecha(1)}).success,false)
  const a = await registro(tmp,'uno',abrir,()=>antes)
  assert.equal(a.sensor,false)
  assert.equal(a.incidencia,"relleno")
  assert.equal(a.fichas[0].creada,antes.toISOString())
  await assert.rejects(registro(tmp,'uno',cerrar,()=>antes))
  await assert.rejects(registro(tmp,'uno',abrir,()=>antes))
  assert.deepEqual((await registro(tmp,'otro')).fichas,[])
  const alCierre = () => new Date(fecha(17))
  const b = await registro(tmp,'uno',cerrar,alCierre)
  await assert.rejects(registro(tmp,'uno',cerrar,alCierre))
  await registro(tmp,'uno',{accion:'importar',fichas:[{...a.fichas[0],pronostico:'mutado'}]},alCierre)
  assert.deepEqual((await registro(tmp,'uno')).fichas,b.fichas)
  assert.equal(b.fichas[0].pronostico,'D')
  assert.equal(b.fichas[0].resultado?.aprendizaje,'J')
  const piloto = escritura.parse({accion:'piloto',datos:pre(17)})
  await assert.rejects(registro(tmp,'uno',piloto,()=>antes))
  const carpeta = join(tmp,'arbrain/server/store/cuartel')
  mkdirSync(carpeta)
  const db = new (process.getBuiltinModule('node:sqlite')!.DatabaseSync)(join(carpeta,'cuartel.db'))
  db.exec('CREATE TABLE mis_videos_ventanas('+Object.keys(historico[0]).join(',')+')')
  const insertar = db.prepare('INSERT INTO mis_videos_ventanas VALUES ('+Object.keys(historico[0]).map(()=>'?').join(',')+')')
  for (const f of historico) insertar.run(...Object.values(f))
  db.exec("UPDATE mis_videos_ventanas SET completa=0 WHERE ventana='28d'")
  const parcial = await registro(tmp,'uno',undefined,()=>antes)
  assert.equal(parcial.incidencia,null)
  assert.equal(parcial.faltantes[1].huecos.length,10)
  db.exec('UPDATE mis_videos_ventanas SET completa=1')
  const guardado = await registro(tmp,'uno',piloto,()=>antes)
  assert.deepEqual(guardado.previas[0],previas[0])
  db.exec('UPDATE mis_videos_ventanas SET vistas=99')
  for (const f of muestra) insertar.run(...Object.values(f))
  db.close()
  const posterior = await registro(tmp,'uno',undefined,()=>new Date(despues))
  assert.equal(posterior.resumen[0].n,1)
  assert.equal(posterior.casos[0].antes?.base.views_7d,104.5)
  assert.equal(posterior.casos[0].real.views_7d,200)
})

test('catálogo PostgreSQL y fechas ISO coinciden sin mezclar días, monedas ni renovaciones', () => {
  const orden = {kind:'new',billingReason:'subscription_create',currency:'USD',videoId:id(17),createdAt:fecha(17),retainedCents:110}
  const orders = [orden, {...orden,kind:'renewal'}, {...orden,kind:'zero'}, {...orden,videoId:null},
    {...orden,currency:'EUR'}, {...orden,createdAt:fecha(46)}, {...orden,createdAt:fecha(16)}]
  const corte = {creationCutoff:fecha(46), orders, paidOrderCount:orders.length}
  for (const published_at of ['2026-12-17 16:00:00+00','2026-12-17 10:00:00.000000-06','2026-12-17T16:00:00Z']) {
    const c = {...corte,catalog:[{video_id:id(17),published_at,link_slug:'demo'}]}
    const r = altasPorVideo(c, 30)
    assert.equal(r.videos.length,1)
    assert.equal(r.videos[0].total_payments,1)
    assert.equal(r.sinVideo,2)
    assert.equal(r.videos[0].total_revenue_cents,110)
    // El piso cuenta altas, sin sumar importes de monedas distintas.
    assert.equal(piso(c,id(17),Date.parse(fecha(17))),2)
  }
  for (const published_at of ['2026-12-17 16:00:00','2026-12-17 16:00:01+00','2026-11-31 16:00:00+00',null]) {
    const c = {...corte,catalog:[{video_id:id(17),published_at,link_slug:'demo'}]}
    assert.equal(altasPorVideo(c,30).videos.length,0)
    assert.equal(piso(c,id(17),Date.parse(fecha(17))),null)
  }
})

import { confirmarBase } from '../../src/features/negocio/libro-servidor'
test('B0 admite el total confirmado sin alterar el día ausente', () => {
  const f: VentanaYT = { video_id: 'abcdefghijk', publicado: '2026-07-01T19:00:00Z', duracion_s: 200,
    desde: '2026-07-01', hasta: '2026-07-28', ventana: '28d', completa: 0, actualizado: fecha(1),
    vistas: null, subs_ganados: null, subs_perdidos: null, retencion_30s: null }
  const t = { video: f.video_id, desde: f.desde, hasta: f.hasta, falta: f.hasta, leido: fecha(2),
    rango: [100,4,2], porVideo: [100,4,2], parcial: [100,4,2] }
  const leer = (x: unknown) => confirmarBase([f], x, Date.parse(fecha(3))).videos[0].real
  assert.equal(leer([t]).subs_netos_por_1k_28d, 20)
  assert.equal(f.completa, 0)
  for (const x of [null, [t,t], [{ ...t, leido: fecha(4) }], [{ ...t, porVideo: [100,4,3] }],
    [{ ...t, falta: '2026-07-30' }], [{ ...t, parcial: [99,4,2] }]]) assert.equal(leer(x).views_28d, null)
})

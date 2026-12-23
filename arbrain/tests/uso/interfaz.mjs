// Desde arbrain: NODE_PATH=<node_modules con playwright> pesado render -- node tests/uso/interfaz.mjs [commit anterior]
// Prueba los componentes y estilos reales sin levantar Next ni cargar sesiones, credenciales o servidores.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve, relative } from 'node:path'
import assert from 'node:assert/strict'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const { build } = require('../../server/node_modules/esbuild')
const postcss = require('postcss')
const tailwind = require('@tailwindcss/postcss')
const base = process.argv[2]
const ruta = resolve('../evidencia')
const iso = ms => new Date(ms).toISOString()

const app = antes => `
import { createRoot } from 'react-dom/client'
import { useRef, useState } from 'react'
import { RecientesNav } from '@/features/chat/components/RecientesNav'
import { SessionItem } from '@/features/chat/components/SessionItem'
import { ContextoChip, ContextoDetalle } from '@/features/chat/components/ContextoChip'
import { contextoDeConversacion } from '@/features/chat/lib/contexto-conversacion'
import { BotonUso } from '@/features/uso/BotonUso'
import { VistaUso } from '@/features/uso/VistaUso'
${antes ? '' : "import { ChipModelo } from '@/features/chat/components/BarraCaja'"}
import css from '@/features/chat/components/composer-ui.module.css'
const contexto = contextoDeConversacion([{role:'assistant',usage:{
  engine:'codex', inputTokens:13930000, outputTokens:70000, contextTotal:1000000,
  contextUsed:200000, model:'gpt-6-astra', effort:'high'
}}])
const movil = innerWidth < 600
window.perfil = 'owner'
function Prueba() {
  const [abierto, cambiar] = useState(false)
  const [selector, abrir] = useState(null)
  const [, actualizar] = useState(0)
  window.cambiarPerfil = rol => { window.perfil = rol; actualizar(n => n+1) }
  const ref = useRef(null)
  return <>
    <aside data-columna-chats style={{width:movil?'100%':300,paddingBlock:14}}>
      <RecientesNav onElegir={()=>{}} tactil={movil}/>
      <div style={{padding:'0 10px'}}>
        <strong style={{fontSize:13,paddingLeft:12}}>Ver todas</strong>
        <SessionItem session={window.sesiones[0]} onSelect={()=>{}} onAbrir={()=>{}} active={false}/>
      </div>
    </aside>
    <footer style={{position:'fixed',bottom:12,left:14,right:14,display:'flex',alignItems:'center',justifyContent:'space-between'}}>
      <BotonUso tactil={movil}/>
      <ContextoChip ref={ref} contexto={contexto} open={abierto} onToggle={()=>cambiar(v=>!v)} />
    </footer>
    {abierto && <ContextoDetalle ancla={ref} account="yt" contexto={contexto} onClose={()=>cambiar(false)} />}
    ${antes ? '' : `{['silencio','capsula'].map(variante => <div key={variante} data-barra={variante} className={css.frame}>
      <div className={css.controls}>
        <ChipModelo variante={variante} modelo="GPT-6.3-Astra" esfuerzo="Muy alto" nivel="xhigh" abierto={selector}
          onModelo={()=>abrir('modelo')} onEsfuerzo={()=>abrir('esfuerzo')} title="Modelo" ariaLabel="Modelo"/>
      </div>
    </div>)}`}
    <VistaUso/>
  </>
}
createRoot(document.getElementById('app')).render(<Prueba/>)
`

async function paquete(antes) {
  const leer = file => antes ? execFileSync('git',['show',base+':arbrain/'+relative(process.cwd(),file)],{encoding:'utf8'}) : readFileSync(file,'utf8')
  const stubs = {
    'next/navigation': "export const usePathname=()=>'/chat',useRouter=()=>({})",
    '@/config': 'export const instalacion=()=>({})',
    '@/hooks/useAuth': "export const useAuth=()=>({profile:{id:window.perfil},user:{id:window.perfil},isOwner:window.perfil==='owner',loading:false,rolConfirmado:true})",
    '@/lib/edicion': "export const esEdicionCliente=()=>window.cliente,valorMarcador=()=>null",
  }
  const bundle = await build({
    stdin:{contents:app(antes),loader:'tsx',resolveDir:process.cwd()}, tsconfig:'tsconfig.json',
    write:false, outdir:'out', bundle:true, jsx:'automatic', define:{'process.env.NODE_ENV':'"production"'},
    plugins:[{name:'aislado',setup(b){
      b.onResolve({filter:/.*/},({path,resolveDir})=>{
        if (Object.hasOwn(stubs,path)) return {path,namespace:'doble'}
        if (antes && path === './LimitesPlan') return {path:resolve(resolveDir,path+'.tsx')}
        if (antes && path === '../hooks/useLimitesPlan') return {path:resolve(resolveDir,path+'.ts')}
      })
      b.onLoad({filter:/.*/,namespace:'doble'},({path})=>({contents:stubs[path]}))
      if (antes) b.onLoad({filter:/src\/features\/(chat|uso)\/.*\.tsx?$/},({path})=>({contents:leer(path),loader:path.endsWith('x')?'tsx':'ts'}))
    }}],
  })
  const from = resolve('src/app/globals.css')
  const css = leer(from).replace("@import 'tailwindcss';", "@import 'tailwindcss' source(none);\n@source '../features/chat/components';\n@source '../features/uso';")
  const estilos = await postcss([tailwind()]).process(css,{from})
  const salida = ext => bundle.outputFiles.find(f => f.path.endsWith(ext)).text
  return { js:salida('.js'), css:estilos.css + salida('.css') }
}

async function verificar(browser, paquete, movil, antes, cliente=false) {
  const viewport = movil ? {width:390,height:844} : {width:1280,height:832}
  const p = await browser.newPage({viewport,hasTouch:movil,isMobile:movil,colorScheme:'light',timezoneId:'America/Mexico_City',reducedMotion:'reduce',serviceWorkers:'block'})
  p.setDefaultTimeout(5000)
  const errores = []
  p.on('pageerror',e=>{errores.push(e.message); console.error(e.message.slice(0,130))})
  const peticiones = []
  const ahora = Date.now()
  const sesiones = ['yt','codex','bro','deepseek'].map((account,i)=>({
    account,id:'demo-'+i,title:['Agenda de la semana','Propuesta de diseño','Plan de contenido','Notas de la entrevista'][i],
    is_favorite:i<2,is_starred:i===0,last_role:'assistant',last_read_at:i===2?null:iso(ahora),updated_at:iso(ahora-i*60000),last_message_at:iso(ahora-i*60000),
  }))
  let caso = 'normal'
  let liberar
  const espera = new Promise(r=>{liberar=r})
  await p.route('**/*',async route=>{
    const url = new URL(route.request().url())
    const cuenta = url.searchParams.get('account')
    const responder = (json,status=200) => route.fulfill({json,status})
    if(url.origin!=='https://aislado.invalid') return route.abort()
    if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<html lang="es" data-estilo="unificado" style="zoom:1.2"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div></html>'})
    if(url.pathname==='/api/chat/sessions') return responder({sessions:url.searchParams.has('fijadas')?sesiones.slice(0,2):sesiones})
    peticiones.push(cuenta||url.pathname)
    if(url.pathname==='/api/cabina/trabajos') return responder({topes:{tokens:{hoy:120000,max:1000000}}})
    if(url.pathname==='/api/chat/proveedores') return responder({consultadoEn:iso(Date.now()),proveedores:['yt','bro','codex','default','antigravity'].map((id,i)=>({
      id,cuenta:id,harness:['codex','claude','codex','claude','antigravity'][i],facturacion:'suscripcion',alias:['canal','sur','norte','sol',null][i],
      estado:{conectado:true,detalle:'privado@example.invalid',plan:id==='antigravity'?'Gemini 77 % semanal':null}
    }))})
    if(url.pathname!=='/api/chat/limits') return route.abort()
    if(caso==='denegado') return responder({},403)
    if(caso==='normal' && cuenta==='bro' && !antes) await espera
    if(caso==='fallo' && cuenta==='yt') return responder({error:'texto privado'},503)
    const codex = ['codex','yt'].includes(cuenta)
    const minutos = n=>iso(Date.now()+60000*n)
    const fila=(id,label,percent,windowMinutes,reset)=>({id,label,percent,windowMinutes,resetsAt:minutos(reset)})
    return responder({account:cuenta,engine:codex?'codex':'claude',plan:codex?'Pro':'Max',available:cuenta!=='bro',reason:cuenta==='bro'?'Cuenta no disponible.':null,
      source:codex?'codex-rate-limits':'claude-usage',observedAt:minutos(caso==='fallo' && cuenta==='codex'?-120:0),
      windows:cuenta==='bro'?[]:[
        fila(codex?'codex:primary':'session','Ventana de 5 h',cuenta==='yt'?0:codex?68:32,300,50),
        fila(codex?'codex:secondary':'weekly_all','Semanal',cuenta==='yt'?19:codex?74:44,10080,2000),
        ...(cuenta==='codex'?[fila('modelo:secondary','Semanal · Modelo de razonamiento avanzado',28,10080,3100)]:[])
      ]})
  })
  await p.goto('https://aislado.invalid/')
  await p.evaluate(({sesiones,cliente})=>Object.assign(window,{sesiones,cliente}),{sesiones,cliente})
  const fuente=readFileSync('public/piezas/fuentes/inter.woff2').toString('base64')
  await p.addStyleTag({content:paquete.css+'@font-face{font-family:Inter;src:url(data:font/woff2;base64,'+fuente+') format("woff2");font-weight:100 900}:root{--font-inter:Inter}'})
  await p.evaluate(()=>document.fonts.ready)
  await p.addScriptTag({content:paquete.js})
  const fotos = {}
  const foto = async (id,el) => {
    const box = await el.boundingBox()
    assert.ok(box && box.y>=-1 && box.x>=-1 && box.x+box.width<=viewport.width+1 && box.y+box.height<=viewport.height+1, id+' fuera de pantalla')
    if(!antes) assert.ok(await el.evaluate(e=>e.scrollWidth<=e.clientWidth+1),id+' desborda horizontalmente')
    fotos[id] = await el.screenshot({animations:'disabled'})
  }
  const lateral=p.locator('aside')
  await lateral.getByText('Hoy',{exact:true}).click()
  await lateral.getByText('Plan de contenido',{exact:true}).waitFor()
  assert.equal(await lateral.locator('[data-cuenta-reciente]').count(),antes&&!cliente?4:0)
  if(!antes) assert.doesNotMatch(await lateral.innerText(),/GPT|DeepSeek|bro/)
  await foto('Chats',lateral)
  const chip=p.locator('[data-contexto-chip]')
  await chip.focus()
  await p.keyboard.press('Enter')
  const panel=p.locator('[data-contexto-detalle]')
  await panel.waitFor()
  if(antes) await panel.getByText('19 % usado',{exact:true}).first().waitFor()
  else {
    assert.deepEqual(peticiones,[])
    assert.doesNotMatch((await chip.getAttribute('title'))+await panel.innerText(),/Último turno|14 M|Límites|Modelo|Esfuerzo/)
    assert.match(await panel.innerText(),/200,000/)
  }
  await foto('Contexto',panel)
  await p.keyboard.press('Escape')
  await panel.waitFor({state:'hidden'})
  if(!antes) assert.ok(await chip.evaluate(e=>document.activeElement===e))
  if (!antes) {
    for (const variante of ['silencio','capsula']) {
      const barra = p.locator('[data-barra="'+variante+'"] [data-selector-chip]')
      const modelo = barra.getByRole('button',{name:'Modelo',exact:true})
      const esfuerzo = barra.getByRole('button',{name:'Esfuerzo: Muy alto'})
      assert.equal(await modelo.textContent(),'GPT-6.3-Astra')
      assert.equal(await modelo.locator('img,svg,[data-arnes]').count(),0)
      assert.ok(await modelo.evaluate(b => {
        const rango = document.createRange()
        rango.selectNodeContents(b.firstElementChild)
        const texto = rango.getBoundingClientRect()
        const estilo = getComputedStyle(b)
        const inicio = (texto.left - b.getBoundingClientRect().left) / b.currentCSSZoom
        const margen = parseFloat(estilo.paddingLeft)
        return b.querySelectorAll('*').length === 1 && texto.width > 0 && margen <= 11 && Math.abs(inicio - margen) < 1
      }), variante+' sin espacio reservado para icono')
      assert.equal(await esfuerzo.locator('[data-barras="4"] rect').count(),4)
      await modelo.click()
      assert.equal(await modelo.getAttribute('aria-expanded'),'true')
      await esfuerzo.click()
      assert.equal(await esfuerzo.getAttribute('aria-expanded'),'true')
      assert.equal(await modelo.getAttribute('aria-expanded'),'false')
    }
    assert.equal(await p.locator('[data-selector-chip] [data-logo-arnes]').count(),0)
  }
  const boton=p.locator('[data-boton-uso]')
  const abrir=async()=>{await boton.focus(); await p.keyboard.press('Enter'); await p.locator('[data-vista-uso]').waitFor()}
  await abrir()
  const uso=p.locator('[data-vista-uso]')
  const tarjeta=id=>p.locator('[data-uso-cuenta="'+id+'"]')
  await tarjeta('default').getByText('32 % usado',{exact:true}).first().waitFor()
  if(cliente) {
    assert.deepEqual(peticiones,['default'])
    assert.equal(await uso.locator('[data-uso-cuenta]').count(),1)
    await p.close()
    return
  }
  await tarjeta('yt').getByText('19 % usado',{exact:true}).waitFor()
  if(!antes) {
    assert.match(await tarjeta('bro').innerText(),/Consultando/)
    for (const [id, marca] of Object.entries({default:'claude', bro:'claude', codex:'codex', yt:'codex', antigravity:'antigravity'})) {
      const logo = tarjeta(id).locator('h3 img[data-logo-arnes]')
      assert.equal(await logo.getAttribute('data-logo-arnes'), marca)
      assert.ok(await logo.evaluate(async img => {
        await img.decode()
        const caja = img.getBoundingClientRect()
        return img.src.startsWith('data:image/png;base64,') && img.alt === '' && img.naturalWidth > 0 &&
          caja.width > 0 && Math.abs(caja.width - caja.height) < 1 && getComputedStyle(img).objectFit === 'contain'
      }))
    }
    liberar()
    await tarjeta('bro').getByText(/no reportó/).waitFor()
    await tarjeta('yt').getByText(/canal/).waitFor()
    assert.match(await tarjeta('codex').innerText(),/norte/)
    assert.match(await tarjeta('yt').innerText(),/0 % usado/)
    assert.equal(await tarjeta('bro').getByRole('progressbar').count(),0)
    assert.equal(await tarjeta('codex').getByRole('progressbar').count(),3)
    assert.doesNotMatch(await uso.innerText(),/privado|@/)
    assert.ok(await uso.locator('[data-popover-scroll]').evaluate(e=>e===document.activeElement))
    await p.keyboard.press('Tab')
    assert.ok(await uso.getByRole('button',{name:'Cerrar'}).evaluate(e=>e===document.activeElement))
    await p.keyboard.press('Shift+Tab')
  }
  await foto('Uso',uso)
  await p.keyboard.press('End')
  const scroll=antes?uso:uso.locator('[data-popover-scroll]')
  await p.waitForFunction(sel=>{const e=document.querySelector(sel);return e.scrollTop>0 && e.scrollTop+e.clientHeight>=e.scrollHeight-2},antes?'[data-vista-uso]':'[data-popover-scroll]')
  assert.equal(await scroll.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true)
  await foto('Uso al final',uso)
  if(!antes) {
    const geometria=await uso.evaluate(e=>{
      const cuentas=[...e.querySelectorAll('[data-uso-cuenta]')].map(c=>c.getBoundingClientRect())
      // Desde el 20 dic 2026 la fila medida es etiqueta · barra · porcentaje: ninguna pieza pisa a la siguiente.
      const filas=[...e.querySelectorAll('[data-uso-fila] div:first-child')].filter(r=>r.children.length>=2)
      return cuentas.every((r,i)=>!i||r.top>=cuentas[i-1].bottom) && filas.every(f=>[...f.children].every((h,k,l)=>!k||l[k-1].getBoundingClientRect().right<=h.getBoundingClientRect().left+1))
    })
    assert.ok(geometria,'solape')
    await p.keyboard.press('Escape')
    await uso.waitFor({state:'hidden'})
    assert.ok(await boton.evaluate(e=>document.activeElement===e))
    caso='fallo'
    await abrir()
    await tarjeta('yt').getByText(/No se pudieron/).waitFor()
    await tarjeta('codex').getByText(/hace 2 h/).waitFor()
    assert.equal(await tarjeta('codex').getByRole('progressbar').count(),0)
    assert.equal(await tarjeta('default').getByRole('progressbar').count(),2)
    assert.doesNotMatch(await uso.innerText(),/privado|@/)
    await p.keyboard.press('End')
    await p.waitForFunction(()=>{const e=document.querySelector('[data-popover-scroll]');return e.scrollTop+e.clientHeight>=e.scrollHeight-2})
    await foto('Fallo y lectura antigua',uso)
    const n=peticiones.length
    await p.evaluate(()=>window.cambiarPerfil('admin'))
    await uso.getByText(/cuenta personal/).waitFor()
    assert.equal(await uso.locator('section').count(),0)
    assert.equal(peticiones.length,n)
    caso='denegado'
    await p.evaluate(()=>window.cambiarPerfil('owner'))
    await uso.getByText(/cuenta personal/).waitFor()
    assert.equal(await uso.locator('section').count(),0)
    assert.deepEqual(peticiones.slice(n).sort(),['bro','codex','default','yt'])
  }
  assert.deepEqual(errores,[])
  await p.close()
  return fotos
}

const browser=await chromium.launch({channel:'chrome',headless:true})
try {
  const fallos=[]
  const antes=base && await paquete(true)
  const despues=await paquete(false)
  for(const movil of [false,true]) {
    const nombre=movil?'movil':'escritorio'
    const a=antes && await verificar(browser,antes,movil,true)
    const b=await verificar(browser,despues,movil,false)
    console.log(nombre,'120% OK · lateral, contexto, carga parcial, ventanas, teclado, scroll, geometría, errores y cambio de perfil')
    if(!a) continue
    fallos.push(b['Fallo y lectura antigua'])
    mkdirSync(ruta,{recursive:true})
    const hoja=await browser.newPage({viewport:{width:1080,height:840}})
    const img=buf=>'<img src="data:image/png;base64,'+buf.toString('base64')+'">'
    const par=(k,izq,der)=>'<section><h2>'+k+'</h2><div>'+img(izq)+img(der)+'</div></section>'
    const estilo='<style>body{font:16px system-ui;margin:0;background:#eef0f6;color:#24314e}main{padding:28px}h1{font-size:24px;margin:0 0 10px}h2{font-size:19px;margin:24px 0 12px}div{display:grid;grid-template-columns:1fr 1fr;justify-items:center;align-items:start}img{border-radius:12px;box-shadow:0 2px 6px #2221;max-width:100%}b{font-size:15px;color:#6148a6}</style>'
    await hoja.setContent(estilo+'<main><h1>Arbrain · '+(movil?'Móvil':'Escritorio')+' al 120 %</h1>Modo claro · Datos ficticios · Componentes aislados<section><div style="margin-top:24px"><b>ANTES</b><b>DESPUÉS</b></div></section>'+['Chats','Contexto','Uso','Uso al final'].map(k=>par(k,a[k],b[k])).join('')+'</main>')
    await hoja.screenshot({path:ruta+'/uso-'+nombre+'.png',fullPage:true})
    if(movil){
      await hoja.setContent(estilo+'<main><h1>Uso · Fallo de yt y lectura caducada de Codex</h1>Modo claro · Datos ficticios · Zoom al 120 %<div style="margin:20px 0"><b>ESCRITORIO</b><b>MÓVIL</b></div><div>'+fallos.map(img).join('')+'</div></main>')
      await hoja.screenshot({path:ruta+'/uso-fallos.png',fullPage:true})
    }
    await hoja.close()
  }
  await verificar(browser,despues,false,false,true)
  console.log('edición cliente OK · solo default')
} finally {await browser.close()}

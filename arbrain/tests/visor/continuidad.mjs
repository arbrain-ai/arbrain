import assert from 'node:assert/strict'
import { abrirChrome, dormir } from './cdp.mjs'
import { createRequire } from 'node:module'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const {build}=createRequire(import.meta.url)('../../server/node_modules/esbuild')
const dir=mkdtempSync(join(tmpdir(),'qa-visor-'))
const archivo=pathToFileURL(process.argv[2]).href
await build({stdin:{contents:`
 import {createRoot} from 'react-dom/client'
 import {VisorVideo} from './src/features/cabina/vistas/visor/VisorVideo'
 createRoot(document.querySelector('main')).render(<VisorVideo clave="prueba" versiones={[{ruta:"prueba",archivo:"ejemplo.mp4",url:${JSON.stringify(archivo)}}]} />)
`,loader:'tsx',resolveDir:process.cwd()},bundle:true,jsx:'automatic',outfile:join(dir,'visor.js'),define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},loader:{'.module.css':'local-css'}})
writeFileSync(join(dir,'index.html'),'<link rel="stylesheet" href="visor.css"><main style="width:760px"></main><script src="visor.js"></script>')
const c = await abrirChrome({ ancho:1280, alto:800 })

try {
 for(const ventana of [false,true]) {
  await c.ir(pathToFileURL(join(dir,'index.html')).href+'?via='+ventana)
  await c.esperar("document.querySelector('video')?.readyState>=1",8000,'cargar vídeo')
  await c.eval(`window.v=document.querySelector('video'); window.pausas=0; v.onpause=()=>pausas++; true`)
  if(ventana) await c.eval('Element.prototype.requestFullscreen=undefined;true')
  const doble = async () => {
   const pos=await c.eval('(()=>{const {left,top,width,height}=v.getBoundingClientRect();return {x:left+width*.35,y:top+height*.47}})()')
   for(const clickCount of [1,2]) {
    for(const type of ['mousePressed','mouseReleased']) await c.cmd('Input.dispatchMouseEvent',{type,button:'left',clickCount,...pos})
    await dormir(65)
   }
   await dormir(650)
  }
  await c.eval('v.play()'); await dormir(550)
  for (const dentro of [true,false]) {
   const anterior=await c.eval('v.currentTime')
   await doble()
   const estado=await c.eval('({dentro:!!v.closest("[data-pantalla]"),pausas,pausado:v.paused,tiempo:v.currentTime})')
   console.log({ventana,dentro,estado})
   assert.equal(estado.dentro,dentro)
   assert.equal(estado.pausas,0)
   assert.ok(!estado.pausado && estado.tiempo>anterior)
  }
  const boton = async nombre => {
    const pos = await c.eval(`(()=>{const r=document.querySelector('button[aria-label="${nombre}"]').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`)
    await c.clic(...pos); await dormir(600)
  }
  await boton('Pantalla completa')
  assert.equal(await c.eval('!!v.closest("[data-pantalla]") && !v.paused'),true)
  await boton('Salir de pantalla completa')
  assert.equal(await c.eval('!v.closest("[data-pantalla]") && !v.paused && pausas===0'),true)
  const xy = await c.eval('(()=>{const r=v.getBoundingClientRect();return [r.left+r.width*.35,r.top+r.height*.47]})()')
  await c.clic(...xy); await dormir(500)
  assert.equal(await c.eval('v.paused'),true)
  await doble()
  assert.equal(await c.eval('v.paused && !!v.closest("[data-pantalla]")'),true)
  await doble()
  assert.equal(await c.eval('v.paused && !v.closest("[data-pantalla]")'),true)
  await c.clic(...xy); await dormir(500)
  assert.equal(await c.eval('v.paused'),false)
 }
} catch(e) { console.log(await c.eval('document.body.innerText.slice(0,90)'), c.eventos.filter(x=>x.method==='Runtime.exceptionThrown').map(x=>x.params.exceptionDetails.exception?.description.slice(0,300))); throw e } finally { await c.cerrar() }

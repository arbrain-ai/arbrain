import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { acotarCss } from '../../src/features/canvas/piezas/formato'

/**
 * 6 dic 2026 · el parpadeo con trackpad en «Mi sistema viable · v1»: el `<style>` que una pieza del kit crea al correr no
 * estaba acotado y el de la pieza siguiente le pisaba sus reglas (pastillas a 9.5 px vivas y a 12 px en el póster). El host
 * acota ahora todo `<style>` que aparezca dentro de una pieza con la MISMA cuenta que su CSS declarado.
 */
const host = readFileSync(path.resolve(__dirname, '../../public/piezas/host.js'), 'utf8')

function acotarDelHost(): (css: string, id: string) => string {
  const ini = host.indexOf('  function acotar(css, id) {')
  assert.ok(ini > 0, 'el host define acotar()')
  const fin = host.indexOf('\n  }\n', ini)
  const fuente = host.slice(ini, fin + 4)
  return vm.runInNewContext(`(${fuente.trim()})`) as (css: string, id: string) => string
}

test('piezas · host: acota el CSS de las piezas igual que formato.ts', () => {
  const acotar = acotarDelHost()
  const casos = [
    '.p19 .sello{font:800 9.5px/1 var(--sans)} .msv .sello{font-size:12px}',
    '/* nota */ @keyframes k{from{opacity:0}to{opacity:1}} .a{animation:k 1s} @font-face{font-family:X;src:url(data:,)}',
    '@import url(x.css); @layer base; .b::after{content:"}{;"} @media (min-width:10px){.c{color:red}}',
    '',
  ]
  for (const css of casos) for (const id of ['vsm', 'raro"id']) assert.equal(acotar(css, id), acotarCss(css, id), css)
})

test('piezas · host: vigila los <style> que crea una pieza y los acota antes de pintar y de la foto', () => {
  assert.match(host, /new MutationObserver/)
  assert.match(host, /p\.raiz = raiz\n\s+acotarEstilos\(p\)\n\s+vigilarEstilos\(p\)/)
  assert.match(host, /return p\.listo\.then\(function \(\) \{\n\s+acotarEstilos\(p\)/)
  assert.match(host, /p\.vigia\.disconnect\(\)/)
})

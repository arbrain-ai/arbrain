/**
 * En qué monitor va la ventana de una entrega (17 dic 2026, caso «abre tres juegos en el monitor izquierdo»).
 *
 * Regla de oro (comando antes que pantalla) y sin permisos nuevos: la disposición de pantallas sale de AppKit por
 * `osascript -l JavaScript` (NSScreen no pide Grabación de pantalla ni Accesibilidad) y se pasa a las coordenadas de
 * Chrome (px de pantalla, origen arriba a la izquierda de la pantalla principal, y hacia abajo). La extensión no lleva el
 * permiso `system.display` y no se le agrega.
 *
 * «Izquierda» es la pantalla cuyo centro horizontal está más a la izquierda en la disposición de Ajustes › Pantallas
 * (nunca por un x negativo ni por el orden de la lista). Un empate (pantallas apiladas), una sola pantalla o no poder
 * leerlas = no se promete el monitor: la entrega lo dice como condición no cumplida, sin inventar.
 */
import { execFile } from 'node:child_process'

export type Monitor = 'izquierda' | 'derecha' | 'principal'
export interface Rect { x: number; y: number; w: number; h: number }
/** Una pantalla en coordenadas de Chrome. `util` excluye la barra de menús y el Dock. */
export interface Pantalla { marco: Rect; util: Rect; principal: boolean; escala: number }

const JXA = 'ObjC.import("AppKit");const ss=$.NSScreen.screens;const o=[];for(let i=0;i<ss.count;i++){const s=ss.objectAtIndex(i);const f=s.frame,v=s.visibleFrame;o.push({f:[f.origin.x,f.origin.y,f.size.width,f.size.height],v:[v.origin.x,v.origin.y,v.size.width,v.size.height],e:s.backingScaleFactor})}JSON.stringify(o)'

/** De AppKit (origen abajo a la izquierda, y hacia arriba) a Chrome. La primera pantalla de NSScreen es la principal. */
export function aCoordenadasChrome(crudas: { f: number[]; v: number[]; e?: number }[]): Pantalla[] {
  if (!crudas.length) return []
  const alto = crudas[0].f[3]
  const r = (a: number[]): Rect => ({ x: Math.round(a[0]), y: Math.round(alto - (a[1] + a[3])), w: Math.round(a[2]), h: Math.round(a[3]) })
  return crudas.map((c, i) => ({ marco: r(c.f), util: r(c.v), principal: i === 0, escala: Number(c.e) || 1 }))
}

let cache: { t: number; p: Pantalla[] | null } | null = null

/** Las pantallas de la Mac (caché de 20 s). null = no se pudieron leer (otra plataforma, sin sesión gráfica). */
export function leerPantallas(topeMs = 2500): Promise<Pantalla[] | null> {
  if (cache && Date.now() - cache.t < 20_000) return Promise.resolve(cache.p)
  if (process.platform !== 'darwin') return Promise.resolve(null)
  return new Promise(ok => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', JXA], { timeout: topeMs }, (err, out) => {
      let p: Pantalla[] | null = null
      if (!err) { try { p = aCoordenadasChrome(JSON.parse(String(out).trim())) } catch { p = null } }
      cache = { t: Date.now(), p }
      ok(p)
    })
  })
}

/** El monitor que el pedido nombra («en el monitor izquierdo», «pantalla de la derecha», «en la principal»). */
export function monitorDelPedido(texto: string): Monitor | null {
  const t = texto.normalize('NFC').toLowerCase()
  const lugar = '(monitor|pantalla|display|screen)'
  if (new RegExp(`${lugar}\\s+(de la |del lado )?izquierd[ao]|izquierd[ao]\\s+${lugar}|left\\s+${lugar}|${lugar}\\s+on the left`).test(t)) return 'izquierda'
  if (new RegExp(`${lugar}\\s+(de la |del lado )?derech[ao]|derech[ao]\\s+${lugar}|right\\s+${lugar}|${lugar}\\s+on the right`).test(t)) return 'derecha'
  if (new RegExp(`${lugar}\\s+principal|${lugar}\\s+de la laptop|main\\s+${lugar}|primary\\s+${lugar}`).test(t)) return 'principal'
  return null
}

/** La pantalla para un monitor pedido, o por qué no se puede prometer. */
export function elegirPantalla(ps: Pantalla[] | null, m: Monitor, plataforma: NodeJS.Platform = process.platform): { pantalla: Pantalla } | { motivo: string; sinSoporte?: true } {
  if (!ps) return plataforma === 'darwin' ? { motivo: 'no pude leer la disposición de pantallas de la Mac' } : { motivo: 'en este equipo no puedo elegir monitor', sinSoporte: true }
  if (!ps.length) return { motivo: 'la Mac no reporta pantallas' }
  if (m === 'principal') return { pantalla: ps.find(p => p.principal) ?? ps[0] }
  if (ps.length < 2) return { motivo: `hay un solo monitor: no hay uno a la ${m}` }
  const centro = (p: Pantalla) => p.marco.x + p.marco.w / 2
  const orden = [...ps].sort((a, b) => centro(a) - centro(b))
  const [uno, dos] = m === 'izquierda' ? [orden[0], orden[1]] : [orden[orden.length - 1], orden[orden.length - 2]]
  if (Math.abs(centro(uno) - centro(dos)) < 1) return { motivo: `dos monitores empatan a la ${m} (apilados): di cuál` }
  return { pantalla: uno }
}

/** Límites de la ventana para ocupar el área útil de la pantalla (estado normal, sin pantalla completa ni otro Space). */
export function limitesPara(p: Pantalla): { left: number; top: number; width: number; height: number } {
  return { left: p.util.x, top: p.util.y, width: p.util.w, height: p.util.h }
}

/** Qué fracción del área de la ventana cae dentro de la pantalla (0–1). */
export function cobertura(v: { left: number; top: number; width: number; height: number }, p: Pantalla): number {
  const a = p.marco
  const w = Math.max(0, Math.min(v.left + v.width, a.x + a.w) - Math.max(v.left, a.x))
  const h = Math.max(0, Math.min(v.top + v.height, a.y + a.h) - Math.max(v.top, a.y))
  const area = v.width * v.height
  return area > 0 ? (w * h) / area : 0
}

/**
 * ¿La pantalla que Chrome le asignó a la ventana (`screen.avail*` de la página) es la elegida? Se compara por el centro
 * del área útil que reporta Chrome: cae dentro del marco de la pantalla elegida. null = Chrome no la dijo.
 */
export function mismaPantalla(chrome: { left: number; top: number; width: number; height: number } | null | undefined, p: Pantalla): boolean | null {
  if (!chrome || ![chrome.left, chrome.top, chrome.width, chrome.height].every(Number.isFinite) || chrome.width <= 0) return null
  const cx = chrome.left + chrome.width / 2, cy = chrome.top + chrome.height / 2
  return cx >= p.marco.x && cx <= p.marco.x + p.marco.w && cy >= p.marco.y && cy <= p.marco.y + p.marco.h
}

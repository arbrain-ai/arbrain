'use client'
/**
 * «Ver tu cerebro › Campos» (6 dic 2026). Daniel: «sorpréndeme… que se sienta un cerebro vivo, no un diagrama».
 *
 * Los 20 campos del conocimiento son neuronas ancla (somas con dendritas propias) agrupadas en cinco lóbulos, uno por rama
 * del árbol. Cada memoria es una neurona chica enganchada por dendritas a sus 1–2 campos. Lo vivo:
 *  · potenciales de acción: pulsos de luz que viajan de las memorias a su campo y entre campos que comparten memorias
 *    (axones); cuando llegan, el soma destella. Los campos con cambios en 48 h disparan más y laten (onda de sonar).
 *  · oro = lo que estudias, morado = lo que vive en tu cerebro artificial. Nada tenue por estado (Daniel, 6 dic).
 *  · 3D: el cerebro en volumen, órbita sola hasta que lo tomas (arrastrar orbita, rueda acerca). 2D: el mismo corte en un
 *    plano (arrastrar mueve, rueda acerca hacia el cursor). Doble clic re-encuadra.
 * Motor: proyección por software sobre <canvas> 2D, como Graph3D (CERO WebGL: el WKWebView de macOS se caía con WebGL,
 * incidente 11 jul 2026). «Reducir movimiento»: sin pulsos, sin órbita y sin latido; llega quieto a su estado final.
 */
import { useEffect, useRef } from 'react'
import { prefiereQuieto } from '@/shared/movimiento'
import { coincide, nacer } from './lienzo-casa'
import { tr, trn } from '@/shared/i18n'
import { acomodar, azar, COLOR_ESTADO, hash32, type Acomodo, type CampoModelo, type MemoriaEnCampo, type ModeloCampos, type V3 } from '../campos/modelo'

interface Props {
  modelo: ModeloCampos
  vista: '2d' | '3d'
  query: string
  campoElegido: string | null
  memoriaElegida: string | null
  onCampo: (id: string | null) => void
  onMemoria: (id: string) => void
}

type RGB = [number, number, number]
const rgbDe = (c: CampoModelo): RGB => COLOR_ESTADO[c.campo.estado].rgb
const aclarar = ([r, g, b]: RGB, t: number): RGB => [r + (255 - r) * t, g + (255 - g) * t, b + (255 - b) * t]
const css = ([r, g, b]: RGB, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`

const SPRITE = 128
function spriteGlow(rgb: RGB): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = SPRITE
  const x = c.getContext('2d')!, h = SPRITE / 2
  const g = x.createRadialGradient(h, h, 0, h, h, h)
  g.addColorStop(0, css(rgb, 0.75)); g.addColorStop(0.18, css(rgb, 0.36)); g.addColorStop(0.45, css(rgb, 0.1)); g.addColorStop(1, css(rgb, 0))
  x.fillStyle = g; x.fillRect(0, 0, SPRITE, SPRITE)
  return c
}
function spriteSoma(rgb: RGB): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = SPRITE
  const x = c.getContext('2d')!, h = SPRITE / 2
  const g = x.createRadialGradient(h * 0.82, h * 0.78, 0, h, h, h)
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.22, css(aclarar(rgb, 0.55))); g.addColorStop(0.66, css(rgb)); g.addColorStop(0.9, css(rgb, 0.92)); g.addColorStop(1, css(rgb, 0))
  x.fillStyle = g; x.beginPath(); x.arc(h, h, h, 0, Math.PI * 2); x.fill()
  return c
}

/** Las dendritas propias de un soma: ramas curvas en pantalla, deterministas por campo. */
function arbor(id: string) {
  const r = azar(hash32(`${id}:arbor`))
  const n = 7 + Math.floor(r() * 4)
  return Array.from({ length: n }, (_, i) => ({ a: (i / n) * Math.PI * 2 + r() * 0.5, l: 1.5 + r() * 1.3, curva: (r() - 0.5) * 0.9, rama: r() > 0.45 ? 0.55 + r() * 0.3 : 0 }))
}

interface Pulso { tipo: 'd' | 'a'; mem?: MemoriaEnCampo; campo: string; desde?: string; t: number; v: number }

const FOV = (48 * Math.PI) / 180

export function CamposLienzo({ modelo, vista, query, campoElegido, memoriaElegida, onCampo, onMemoria }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const vivo = useRef({ query, campoElegido, memoriaElegida, onCampo, onMemoria })
  vivo.current = { query, campoElegido, memoriaElegida, onCampo, onMemoria }

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const tresD = vista === '3d'
    const quieto = prefiereQuieto()
    const ac: Acomodo = acomodar(modelo, tresD ? 3 : 2)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let W = 0, H = 0

    // ── Lo que se pinta ──────────────────────────────────────────────────────────────────────────────────────
    const glows = new Map<string, HTMLCanvasElement>(), somas = new Map<string, HTMLCanvasElement>()
    for (const e of Object.values(COLOR_ESTADO)) { glows.set(e.hex, spriteGlow(e.rgb)); somas.set(e.hex, spriteSoma(e.rgb)) }
    const blanco = spriteGlow([255, 244, 225])
    const campos = modelo.campos.map((c) => ({
      c, p: ac.campos.get(c.campo.id)!, rgb: rgbDe(c), hex: COLOR_ESTADO[c.campo.estado].hex, arbor: arbor(c.campo.id),
      fase: (hash32(c.campo.id) % 1000) / 1000 * Math.PI * 2, destello: 0, sx: 0, sy: 0, k: 1, z: 0, pr: 0,
      escalon: Math.max(0, modelo.ramas.findIndex((r) => r.n === c.campo.rama)),
    })).filter((x) => x.p)
    const porCampo = new Map(campos.map((x) => [x.c.campo.id, x]))
    const mems = modelo.memorias.map((m) => {
      const p = ac.memorias.get(m.node.id)
      const dueno = porCampo.get(m.campos[0])
      const rnd = azar(hash32(`${m.node.id}:curva`))
      return p && dueno ? { m, p, rgb: aclarar(dueno.rgb, 0.4), curvas: m.campos.map(() => (rnd() - 0.5) * 0.5), sx: 0, sy: 0, k: 1, z: 0 } : null
    }).filter((x): x is NonNullable<typeof x> => !!x)
    const porMem = new Map(mems.map((x) => [x.m.node.id, x]))
    const lazos = modelo.lazos.map((l) => ({ ...l, a: porCampo.get(l.a), b: porCampo.get(l.b) })).filter((l) => l.a && l.b) as { a: typeof campos[number]; b: typeof campos[number]; peso: number }[]
    const pesoMax = Math.max(1, ...lazos.map((l) => l.peso))
    const rnd = azar(7)
    const polvo = Array.from({ length: tresD ? 170 : 120 }, () => {
      const az = rnd() * Math.PI * 2, el = (rnd() - 0.5) * Math.PI, rad = 150 + rnd() * 220
      return { p: [rad * Math.cos(el) * Math.sin(az), rad * Math.sin(el), rad * Math.cos(el) * Math.cos(az)] as V3, a: 0.08 + rnd() * 0.3, r: 0.5 + rnd() * 1.1, u: rnd(), v: rnd() }
    })

    // ── Cámara ─────────────────────────────────────────────────────────────────────────────────────────────────
    let extension = 10
    for (const x of campos) extension = Math.max(extension, Math.hypot(...x.p) + x.c.radio + 4)
    for (const x of mems) extension = Math.max(extension, Math.hypot(...x.p) + 2)
    const cam = { theta: 0.5, phi: 0.2, dist: 0, ox: 0, oy: 0, k: 1, giro: !quieto }
    let ajustada = false
    const encuadrar = () => {
      if (tresD) cam.dist = (extension / Math.tan(FOV / 2)) * (W / H < 1.1 ? 1.45 : 1.08)
      else {
        const xs = [...campos.map((c) => [c.p[0] - c.c.radio * 2.6, c.p[0] + c.c.radio * 2.6]), ...mems.map((m) => [m.p[0], m.p[0]])].flat()
        const ys = [...campos.map((c) => [c.p[1] - c.c.radio * 2.6 - 7, c.p[1] + c.c.radio * 2.6 + 4]), ...mems.map((m) => [m.p[1], m.p[1]]),
          ...ac.lobulos.map((l) => [l.centro[1] - l.radio * 0.92 - 11, l.centro[1] - l.radio * 0.92 - 11])].flat()
        const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys)
        cam.k = Math.min((W - 40) / w, (H - 90) / h)
        cam.ox = -(Math.max(...xs) + Math.min(...xs)) / 2
        cam.oy = -(Math.max(...ys) + Math.min(...ys)) / 2 + 8 / cam.k
      }
    }
    const tamano = () => {
      const r = canvas.parentElement?.getBoundingClientRect()
      if (!r || r.width < 10 || r.height < 10) return false
      if (Math.abs(r.width - W) > 1 || Math.abs(r.height - H) > 1) {
        W = r.width; H = r.height
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
        canvas.style.width = `${W}px`; canvas.style.height = `${H}px`
        if (!ajustada) { encuadrar(); ajustada = true }
      }
      return true
    }
    const ro = new ResizeObserver(() => tamano())
    if (canvas.parentElement) ro.observe(canvas.parentElement)

    let cx = 0, cy = 0, cz = 0, rX = 1, rZ = 0, uX = 0, uY = 1, uZ = 0, fX = 0, fY = 0, fZ = -1, focal = 1
    const base = () => {
      const cp = Math.cos(cam.phi)
      cx = cam.dist * cp * Math.sin(cam.theta); cy = cam.dist * Math.sin(cam.phi); cz = cam.dist * cp * Math.cos(cam.theta)
      let fx = -cx, fy = -cy, fz = -cz
      const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl
      const rl = Math.hypot(fz, fx) || 1
      rX = -fz / rl; rZ = fx / rl
      uX = -rZ * fy; uY = rZ * fx - rX * fz; uZ = rX * fy
      fX = fx; fY = fy; fZ = fz
      focal = H / 2 / Math.tan(FOV / 2)
    }
    /** Mundo → pantalla. y del mundo va hacia arriba en 3D; en 2D el plano usa y hacia abajo (como el corte). */
    const proyectar = (p: V3): { sx: number; sy: number; k: number; z: number } | null => {
      if (!tresD) return { sx: W / 2 + (p[0] + cam.ox) * cam.k, sy: H / 2 + (p[1] + cam.oy) * cam.k, k: cam.k, z: 0 }
      const dx = p[0] - cx, dy = p[1] - cy, dz = p[2] - cz
      const zc = dx * fX + dy * fY + dz * fZ
      if (zc < 2) return null
      return { sx: W / 2 + ((dx * rX + dz * rZ) * focal) / zc, sy: H / 2 - ((dx * uX + dy * uY + dz * uZ) * focal) / zc, k: focal / zc, z: zc }
    }
    const niebla = (z: number) => (tresD ? 1 - Math.min(Math.max((z - (cam.dist - extension)) / (extension * 2), 0), 1) * 0.5 : 1)

    // ── Pulsos (potenciales de acción) ────────────────────────────────────────────────────────────────────────
    const pulsos: Pulso[] = []
    const tasa = (c: CampoModelo) => 0.25 + 0.16 * Math.sqrt(c.memorias.length) + 1.8 * c.brillo
    const sembrar = (dt: number) => {
      if (quieto || pulsos.length > 160) return
      for (const x of campos) {
        if (!x.c.memorias.length || Math.random() > tasa(x.c) * dt) continue
        const recientes = x.c.memorias.filter((m) => m.ahora)
        const m = recientes.length && Math.random() < 0.55 ? recientes[(Math.random() * recientes.length) | 0] : x.c.memorias[(Math.random() * x.c.memorias.length) | 0]
        pulsos.push({ tipo: 'd', mem: m, campo: x.c.campo.id, t: 0, v: 0.55 + Math.random() * 0.5 })
      }
      for (const l of lazos) {
        if (Math.random() > (0.05 + 0.35 * (l.peso / pesoMax)) * dt) continue
        const ida = Math.random() < 0.5
        pulsos.push({ tipo: 'a', campo: (ida ? l.b : l.a).c.campo.id, desde: (ida ? l.a : l.b).c.campo.id, t: 0, v: 0.28 + Math.random() * 0.22 })
      }
    }
    /** Punto de una curva cuadrática a..b con control desplazado (en pantalla). */
    const curva = (ax: number, ay: number, bx: number, by: number, desvio: number) => {
      const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay
      return { qx: mx - dy * desvio, qy: my + dx * desvio }
    }
    const en = (ax: number, ay: number, qx: number, qy: number, bx: number, by: number, t: number) => {
      const u = 1 - t
      return [u * u * ax + 2 * u * t * qx + t * t * bx, u * u * ay + 2 * u * t * qy + t * t * by]
    }
    /** El control de un axón: hacia el centro del cerebro (las fibras cruzan por dentro, como el cuerpo calloso). */
    const controlAxon = (a: V3, b: V3): V3 => [(a[0] + b[0]) * 0.3, (a[1] + b[1]) * 0.3 + (tresD ? 0 : -4), (a[2] + b[2]) * 0.3]

    const nacio = nacer(`campos:${vista}:${modelo.memorias.length}:${modelo.campos.length}`)
    const entrada = (escalon: number, retraso = 0, dur = 900) => {
      if (nacio == null) return 1
      const p = Math.min(1, Math.max(0, (performance.now() - nacio - retraso - escalon * 140) / dur))
      return p === 1 ? 1 : 1 - Math.pow(2, -10 * p)
    }

    let hover: { tipo: 'campo' | 'mem'; id: string } | null = null
    let ultimo = performance.now()
    const orden: number[] = []

    const dibujar = () => {
      const ahora = performance.now()
      const dt = Math.min(0.05, (ahora - ultimo) / 1000); ultimo = ahora
      const { query: q, campoElegido: selC, memoriaElegida: selM } = vivo.current
      if (tresD && cam.giro) cam.theta += dt * 0.07
      if (tresD) base()
      const t = ahora / 1000
      const lq = q.trim().toLowerCase()
      const coinciden = lq ? new Set(mems.filter((x) => coincide(x.m.node, lq)).map((x) => x.m.node.id)) : null
      const camposQ = lq ? new Set(campos.filter((x) => x.c.campo.nombre.toLowerCase().includes(lq)).map((x) => x.c.campo.id)) : null
      const foco = hover?.tipo === 'campo' ? hover.id : selC
      const memFoco = hover?.tipo === 'mem' ? hover.id : selM

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#060609'; ctx.fillRect(0, 0, W, H)
      const neb = ctx.createRadialGradient(W * 0.5, H * 0.48, 0, W * 0.5, H * 0.48, Math.max(W, H) * 0.7)
      neb.addColorStop(0, 'rgba(120,52,220,0.10)'); neb.addColorStop(0.5, 'rgba(90,40,170,0.035)'); neb.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = neb; ctx.fillRect(0, 0, W, H)

      // Polvo: estrellas fijas en 3D (paralaje al orbitar); en 2D, motas que derivan lento
      for (const s of polvo) {
        let sx: number, sy: number
        if (tresD) { const p = proyectar(s.p); if (!p) continue; sx = p.sx; sy = p.sy }
        else { sx = ((s.u * W + t * 3 * (s.v - 0.5)) % W + W) % W; sy = ((s.v * H + t * 2 * (s.u - 0.5)) % H + H) % H }
        ctx.globalAlpha = s.a * (0.7 + 0.3 * Math.sin(t * 0.8 + s.u * 9))
        ctx.fillStyle = s.v < 0.75 ? '#fff' : '#c4b5fd'
        ctx.fillRect(sx, sy, s.r, s.r)
      }
      ctx.globalAlpha = 1

      // Proyectar todo una vez por frame
      for (const x of campos) { const p = proyectar(x.p); if (p) { x.sx = p.sx; x.sy = p.sy; x.k = p.k; x.z = p.z } }
      for (const x of mems) { const p = proyectar(x.p); if (p) { x.sx = p.sx; x.sy = p.sy; x.k = p.k; x.z = p.z } }

      // Lóbulos: un aura por rama (región del cerebro), tibia si ahí hay algo que estudias
      ctx.globalCompositeOperation = 'lighter'
      for (const l of ac.lobulos) {
        const p = proyectar(l.centro); if (!p) continue
        const estudia = campos.some((x) => x.c.campo.rama === l.rama.n && x.c.campo.estado === 'estudia')
        const rr = l.radio * p.k * 1.3
        const g = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, rr)
        const col: RGB = estudia ? [255, 150, 60] : [150, 90, 250]
        g.addColorStop(0, css(col, 0.075)); g.addColorStop(0.6, css(col, 0.03)); g.addColorStop(1, css(col, 0))
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.sx, p.sy, rr, 0, Math.PI * 2); ctx.fill()
      }

      // Axones entre campos que comparten memorias
      for (const l of lazos) {
        const ea = entrada(l.a.escalon, 500), eb = entrada(l.b.escalon, 500)
        if (ea * eb < 0.05) continue
        const q = proyectar(controlAxon(l.a.p, l.b.p)); if (!q) continue
        const toca = foco && (l.a.c.campo.id === foco || l.b.c.campo.id === foco)
        const g = ctx.createLinearGradient(l.a.sx, l.a.sy, l.b.sx, l.b.sy)
        const al = (toca ? 0.55 : 0.12 + 0.2 * (l.peso / pesoMax)) * Math.min(ea, eb) * (foco && !toca ? 0.45 : 1)
        g.addColorStop(0, css(l.a.rgb, al)); g.addColorStop(1, css(l.b.rgb, al))
        ctx.strokeStyle = g
        ctx.lineWidth = (0.6 + Math.log2(1 + l.peso) * 0.55) * (tresD ? Math.min(1.6, Math.max(0.5, (l.a.k + l.b.k) / 2 / 6)) : 1)
        ctx.beginPath(); ctx.moveTo(l.a.sx, l.a.sy); ctx.quadraticCurveTo(q.sx, q.sy, l.b.sx, l.b.sy); ctx.stroke()
      }
      ctx.globalCompositeOperation = 'source-over'

      // Dendritas memoria → campo, en lotes por campo (un trazo por color)
      const eMem = entrada(4, 650, 1100)
      for (const x of campos) {
        const toca = foco === x.c.campo.id
        const ab = (toca ? 0.5 : foco ? 0.06 : 0.13) * eMem
        if (ab < 0.01) continue
        ctx.strokeStyle = css(aclarar(x.rgb, 0.15), ab); ctx.lineWidth = toca ? 0.9 : 0.6
        ctx.beginPath()
        for (const m of x.c.memorias) {
          const mm = porMem.get(m.node.id); if (!mm) continue
          const i = m.campos.indexOf(x.c.campo.id)
          const { qx, qy } = curva(mm.sx, mm.sy, x.sx, x.sy, mm.curvas[i] ?? 0)
          ctx.moveTo(mm.sx, mm.sy); ctx.quadraticCurveTo(qx, qy, x.sx, x.sy)
        }
        ctx.stroke()
      }
      // Dendritas encendidas: las memorias que cambiaron en 48 h y la memoria enfocada
      for (const mm of mems) {
        const enf = mm.m.node.id === memFoco
        if (!mm.m.ahora && !enf) continue
        for (let i = 0; i < mm.m.campos.length; i++) {
          const x = porCampo.get(mm.m.campos[i]); if (!x) continue
          const { qx, qy } = curva(mm.sx, mm.sy, x.sx, x.sy, mm.curvas[i] ?? 0)
          ctx.strokeStyle = enf ? 'rgba(255,255,255,0.85)' : css(aclarar(x.rgb, 0.35), 0.42 * eMem); ctx.lineWidth = enf ? 1.4 : 1
          ctx.beginPath(); ctx.moveTo(mm.sx, mm.sy); ctx.quadraticCurveTo(qx, qy, x.sx, x.sy); ctx.stroke()
        }
      }

      // Pulsos: avanzan, pintan su estela y, al llegar, el soma destella
      sembrar(dt)
      ctx.globalCompositeOperation = 'lighter'
      for (let i = pulsos.length - 1; i >= 0; i--) {
        const pu = pulsos[i]
        pu.t += dt * pu.v
        const x = porCampo.get(pu.campo)
        let ax: number, ay: number, qx: number, qy: number
        if (pu.tipo === 'd') {
          const mm = pu.mem && porMem.get(pu.mem.node.id)
          if (!mm || !x) { pulsos.splice(i, 1); continue }
          ax = mm.sx; ay = mm.sy
          ;({ qx, qy } = curva(mm.sx, mm.sy, x.sx, x.sy, mm.curvas[pu.mem!.campos.indexOf(pu.campo)] ?? 0))
        } else {
          const d = pu.desde ? porCampo.get(pu.desde) : null
          const q = d && x ? proyectar(controlAxon(d.p, x.p)) : null
          if (!d || !x || !q) { pulsos.splice(i, 1); continue }
          ax = d.sx; ay = d.sy; qx = q.sx; qy = q.sy
        }
        if (pu.t >= 1) { x.destello = Math.min(1, x.destello + (pu.tipo === 'a' ? 0.35 : 0.18)); pulsos.splice(i, 1); continue }
        const ex = entrada(x.escalon, 900)
        for (let s = 0; s < 5; s++) {
          const tt = Math.max(0, pu.t - s * 0.022)
          const [px, py] = en(ax, ay, qx, qy, x.sx, x.sy, tt)
          const r = (pu.tipo === 'a' ? 7 : 5) * (1 - s * 0.17)
          ctx.globalAlpha = (s === 0 ? 0.95 : 0.5 - s * 0.08) * ex * (foco && foco !== pu.campo && foco !== pu.desde ? 0.35 : 1)
          ctx.drawImage(s === 0 ? blanco : glows.get(x.hex)!, px - r, py - r, r * 2, r * 2)
        }
      }
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'

      // Memorias: neuronas chicas del color de su campo; las de 48 h, calientes y con anillo
      for (const mm of mems) {
        const enf = mm.m.node.id === memFoco
        const del = mm.m.campos.includes(foco ?? '')
        const enBusqueda = coinciden?.has(mm.m.node.id)
        let a = eMem * niebla(mm.z) * (coinciden ? (enBusqueda ? 1 : 0.18) : foco ? (del ? 1 : 0.35) : 0.9)
        if (enf) a = 1
        const r = Math.max(1.3, (mm.m.ahora ? 0.75 : 0.5) * mm.k) * (enf ? 1.8 : 1)
        ctx.globalAlpha = a
        ctx.fillStyle = mm.m.ahora ? '#fff' : css(mm.rgb)
        ctx.beginPath(); ctx.arc(mm.sx, mm.sy, r, 0, Math.PI * 2); ctx.fill()
        if (mm.m.ahora || enBusqueda || enf) {
          ctx.strokeStyle = enf ? '#fff' : enBusqueda ? 'rgba(196,181,253,0.95)' : css(mm.rgb, 0.8 * (0.6 + 0.4 * Math.sin(t * 3 + mm.p[0])))
          ctx.lineWidth = 1.1
          ctx.beginPath(); ctx.arc(mm.sx, mm.sy, r + 2.2, 0, Math.PI * 2); ctx.stroke()
        }
      }
      ctx.globalAlpha = 1

      // Campos: depth-sort (en 3D los cercanos tapan a los lejanos)
      orden.length = 0
      for (let i = 0; i < campos.length; i++) orden.push(i)
      if (tresD) orden.sort((a, b) => campos[b].z - campos[a].z)
      for (const i of orden) {
        const x = campos[i]
        const e = entrada(x.escalon, 120)
        if (e < 0.01) continue
        x.destello *= Math.pow(0.12, dt)
        const latido = quieto ? 1 : 1 + Math.sin(t * (1.1 + x.c.brillo * 1.6) + x.fase) * (0.025 + 0.05 * x.c.brillo)
        const pr = Math.max(5, x.c.radio * x.k) * e * latido
        x.pr = pr
        const fog = tresD ? 0.78 + 0.22 * niebla(x.z) : 1
        const brillo = 1 + 0.7 * x.c.brillo + 0.6 * x.destello
        const elegido = selC === x.c.campo.id, enFoco = foco === x.c.campo.id
        // Arborización propia: dendritas gruesas que salen del soma
        ctx.strokeStyle = css(aclarar(x.rgb, 0.1), 0.55 * e * fog); ctx.lineCap = 'round'
        for (const d of x.arbor) {
          const ang = d.a + (quieto ? 0 : Math.sin(t * 0.4 + x.fase + d.a) * 0.06)
          const l = Math.min(pr * d.l, pr + 34) * (1 + 0.15 * x.c.brillo)
          const bx = x.sx + Math.cos(ang) * l, by = x.sy + Math.sin(ang) * l
          const qx = x.sx + Math.cos(ang + d.curva) * l * 0.55, qy = x.sy + Math.sin(ang + d.curva) * l * 0.55
          ctx.lineWidth = Math.min(3.2, Math.max(0.8, pr * 0.14))
          ctx.beginPath(); ctx.moveTo(x.sx, x.sy); ctx.quadraticCurveTo(qx, qy, bx, by); ctx.stroke()
          if (d.rama) {
            const ox = x.sx + Math.cos(ang) * l * d.rama, oy = x.sy + Math.sin(ang) * l * d.rama
            ctx.lineWidth = Math.min(1.8, Math.max(0.6, pr * 0.07))
            ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + Math.cos(ang + 0.7) * l * 0.4, oy + Math.sin(ang + 0.7) * l * 0.4); ctx.stroke()
          }
        }
        // Halo aditivo: el brillo crece con los cambios de 48 h y con cada pulso que llega
        ctx.globalCompositeOperation = 'lighter'
        const gr = Math.min(pr * (3.4 + 1.6 * x.c.brillo + 1.2 * x.destello), pr + 110)
        ctx.globalAlpha = Math.min(1, 0.62 * brillo) * e * fog
        ctx.drawImage(glows.get(x.hex)!, x.sx - gr, x.sy - gr, gr * 2, gr * 2)
        ctx.globalCompositeOperation = 'source-over'
        // Onda de sonar: este campo cambió en las últimas 48 h
        if (x.c.recientes > 0 && !quieto) {
          for (let k = 0; k < 2; k++) {
            const f = ((t * 0.45 + x.fase / 6.28 + k * 0.5) % 1)
            ctx.globalAlpha = (1 - f) * 0.55 * e
            ctx.strokeStyle = css(aclarar(x.rgb, 0.3)); ctx.lineWidth = 1.4
            ctx.beginPath(); ctx.arc(x.sx, x.sy, pr * (1.2 + f * 2.6), 0, Math.PI * 2); ctx.stroke()
          }
        }
        ctx.globalAlpha = e * fog
        ctx.drawImage(somas.get(x.hex)!, x.sx - pr, x.sy - pr, pr * 2, pr * 2)
        if (elegido || enFoco || camposQ?.has(x.c.campo.id)) {
          ctx.globalAlpha = 1
          ctx.strokeStyle = elegido ? '#fff' : 'rgba(255,255,255,0.7)'; ctx.lineWidth = elegido ? 2 : 1.4
          ctx.beginPath(); ctx.arc(x.sx, x.sy, pr + 5, 0, Math.PI * 2); ctx.stroke()
        }
        ctx.globalAlpha = 1
      }

      // Etiquetas: nombre y cifras de cada campo (siempre: ningún campo tenue) y la pregunta de cada lóbulo, acomodadas sin
      // encimarse. Cada campo prueba abajo, arriba, derecha e izquierda de su soma; gana el primer hueco libre. En 3D, si no
      // hay hueco, calla la del campo más lejano (vuelve al girar); en 2D se queda abajo.
      const cajas: { x0: number; y0: number; x1: number; y1: number }[] = []
      const choca = (b: { x0: number; y0: number; x1: number; y1: number }) => cajas.some((q) => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0)
      const tapaSoma = (b: { x0: number; y0: number; x1: number; y1: number }, propio: typeof campos[number]) => campos.some((o) => {
        if (o === propio || !(o.pr > 0)) return false
        const px = Math.max(b.x0, Math.min(o.sx, b.x1)), py = Math.max(b.y0, Math.min(o.sy, b.y1))
        return Math.hypot(px - o.sx, py - o.sy) < o.pr * 0.9
      })
      const porTamano = [...campos].sort((a, b) => (tresD ? a.z - b.z : 0) || b.c.memorias.length - a.c.memorias.length)
      ctx.lineJoin = 'round'
      for (const x of porTamano) {
        const e = entrada(x.escalon, 120)
        if (e < 0.01) continue
        const pr = x.pr
        const fs = Math.round(Math.min(16, Math.max(11, 9.5 + pr * 0.12)))
        const cifra = trn(x.c.memorias.length, '{n} memoria', '{n} memorias')
        const extra = x.c.recientes ? tr(' · {n} en 48 h', { n: x.c.recientes }) : ''
        ctx.font = `700 ${fs}px Montserrat, system-ui, sans-serif`
        const wN = ctx.measureText(x.c.campo.nombre).width
        ctx.font = `600 ${fs - 2.5}px Montserrat, system-ui, sans-serif`
        const w1 = ctx.measureText(cifra).width, w2 = ctx.measureText(extra).width
        const w = Math.max(wN, w1 + w2) + 6, h = fs * 2 + 2
        const sep = pr * 1.15 + 5
        const opciones = [
          { cx: x.sx, y0: x.sy + sep },
          { cx: x.sx, y0: x.sy - sep - h },
          { cx: x.sx + sep + w / 2, y0: x.sy - h / 2 },
          { cx: x.sx - sep - w / 2, y0: x.sy - h / 2 },
          { cx: x.sx + sep * 0.8 + w / 2, y0: x.sy + sep * 0.6 },
          { cx: x.sx - sep * 0.8 - w / 2, y0: x.sy + sep * 0.6 },
          { cx: x.sx + sep * 0.8 + w / 2, y0: x.sy - sep * 0.6 - h },
          { cx: x.sx - sep * 0.8 - w / 2, y0: x.sy - sep * 0.6 - h },
          { cx: x.sx, y0: x.sy + sep + h * 0.9 },
        ]
        let elegida = opciones.find((o) => { const b = { x0: o.cx - w / 2, y0: o.y0, x1: o.cx + w / 2, y1: o.y0 + h }; return !choca(b) && !tapaSoma(b, x) })
        if (!elegida) { if (tresD && x.c.campo.id !== selC && x.c.campo.id !== foco) continue; elegida = opciones[0] }
        cajas.push({ x0: elegida.cx - w / 2, y0: elegida.y0, x1: elegida.cx + w / 2, y1: elegida.y0 + h })
        ctx.globalAlpha = Math.min(1, e * 1.2) * (tresD ? 0.82 + 0.18 * niebla(x.z) : 1)
        ctx.textBaseline = 'top'; ctx.textAlign = 'center'
        ctx.font = `700 ${fs}px Montserrat, system-ui, sans-serif`
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(6,6,9,0.9)'
        ctx.strokeText(x.c.campo.nombre, elegida.cx, elegida.y0); ctx.fillStyle = '#fafafa'; ctx.fillText(x.c.campo.nombre, elegida.cx, elegida.y0)
        ctx.font = `600 ${fs - 2.5}px Montserrat, system-ui, sans-serif`
        const x0 = elegida.cx - (w1 + w2) / 2, ty2 = elegida.y0 + fs + 2
        ctx.textAlign = 'left'; ctx.lineWidth = 3.5
        ctx.strokeText(cifra + extra, x0, ty2)
        ctx.fillStyle = css(aclarar(x.rgb, 0.45)); ctx.fillText(cifra, x0, ty2)
        if (extra) { ctx.fillStyle = '#fff'; ctx.fillText(extra, x0 + w1, ty2) }
      }

      // Lóbulos: su pregunta encima (la rama del árbol que responden); sube si choca y, en 3D, calla si no cabe
      for (const l of ac.lobulos) {
        const tope: V3 = tresD ? [l.centro[0], l.centro[1] + l.radio * 0.95, l.centro[2]] : [l.centro[0], l.centro[1] - l.radio * 0.92, 0]
        const p = proyectar(tope); if (!p) continue
        const pregunta = l.rama.pregunta.toUpperCase()
        const sub = `${tr(l.nombre)} · ${l.rama.disciplina}`
        ctx.font = '700 12px Montserrat, system-ui, sans-serif'
        const w = Math.max(ctx.measureText(pregunta).width, ctx.measureText(sub).width * 0.9) + 8
        let y = p.sy, puesto = false
        for (let k = 0; k < 6; k++) {
          const b = { x0: p.sx - w / 2, y0: y - 30, x1: p.sx + w / 2, y1: y + 2 }
          if (!choca(b) && b.y0 > 4) { cajas.push(b); puesto = true; break }
          y -= 16
        }
        if (!puesto) { if (tresD) continue; y = p.sy }
        const e = entrada(modelo.ramas.indexOf(l.rama), 300)
        ctx.globalAlpha = e * (tresD ? 0.6 + 0.4 * niebla(p.z) : 1)
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(6,6,9,0.92)'
        ctx.strokeText(pregunta, p.sx, y - 14); ctx.fillStyle = '#e9d5ff'; ctx.fillText(pregunta, p.sx, y - 14)
        ctx.font = '600 10.5px Montserrat, system-ui, sans-serif'
        ctx.strokeText(sub, p.sx, y); ctx.fillStyle = '#a1a1aa'; ctx.fillText(sub, p.sx, y)
      }
      ctx.globalAlpha = 1

      // Hover sobre una memoria: su título
      if (hover?.tipo === 'mem') {
        const mm = porMem.get(hover.id)
        if (mm) {
          const titulo = mm.m.node.title.length > 54 ? mm.m.node.title.slice(0, 52) + '…' : mm.m.node.title
          const campos2 = mm.m.campos.map((c) => modelo.porId.get(c)?.campo.nombre).filter(Boolean).join(' · ')
          ctx.font = '600 12px Montserrat, system-ui, sans-serif'
          const w = Math.max(ctx.measureText(titulo).width, ctx.measureText(campos2).width * 0.92) + 20
          const bx = Math.min(W - w - 8, Math.max(8, mm.sx + 12)), by = Math.max(8, mm.sy - 46)
          ctx.fillStyle = 'rgba(16,16,22,0.94)'; ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1
          ctx.beginPath(); ctx.roundRect(bx, by, w, 40, 8); ctx.fill(); ctx.stroke()
          ctx.textAlign = 'left'; ctx.textBaseline = 'top'
          ctx.fillStyle = '#fafafa'; ctx.fillText(titulo, bx + 10, by + 7)
          ctx.font = '500 11px Montserrat, system-ui, sans-serif'; ctx.fillStyle = '#a1a1aa'; ctx.fillText(campos2, bx + 10, by + 23)
        }
      }
    }

    let parar = false, raf = 0
    const paso = () => { if (parar) return; if (tamano()) dibujar(); raf = requestAnimationFrame(paso) }
    paso()

    // ── Interacción ─────────────────────────────────────────────────────────────────────────────────────────────
    const pos = (e: MouseEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
    const tocar = (px: number, py: number): { tipo: 'campo' | 'mem'; id: string } | null => {
      let mejor: { tipo: 'campo' | 'mem'; id: string; z: number } | null = null
      for (const x of campos) {
        const rr = Math.max(x.pr * 1.25, 12)
        if ((px - x.sx) ** 2 + (py - x.sy) ** 2 <= rr * rr && (!mejor || x.z < mejor.z)) mejor = { tipo: 'campo', id: x.c.campo.id, z: x.z }
      }
      if (mejor) return mejor
      let d0 = 49
      for (const mm of mems) {
        const d = (px - mm.sx) ** 2 + (py - mm.sy) ** 2
        if (d < d0) { d0 = d; mejor = { tipo: 'mem', id: mm.m.node.id, z: mm.z } }
      }
      return mejor
    }
    let abajo = false, movido = 0, lx = 0, ly = 0
    const down = (e: PointerEvent) => { try { canvas.setPointerCapture(e.pointerId) } catch { /* sintético */ } abajo = true; movido = 0; const p = pos(e); lx = p.x; ly = p.y }
    const move = (e: PointerEvent) => {
      const p = pos(e)
      if (!abajo) { hover = tocar(p.x, p.y); canvas.style.cursor = hover ? 'pointer' : tresD ? 'grab' : 'move'; return }
      const dx = p.x - lx, dy = p.y - ly
      movido += Math.abs(dx) + Math.abs(dy); lx = p.x; ly = p.y
      if (movido > 3) cam.giro = false
      if (tresD) { cam.theta -= dx * 0.0055; cam.phi = Math.min(1.3, Math.max(-1.3, cam.phi + dy * 0.0055)) }
      else { cam.ox += dx / cam.k; cam.oy += dy / cam.k }
      canvas.style.cursor = 'grabbing'
    }
    const up = (e: PointerEvent) => {
      abajo = false
      if (movido < 5) {
        const p = pos(e)
        const h = tocar(p.x, p.y)
        if (h?.tipo === 'campo') vivo.current.onCampo(h.id)
        else if (h?.tipo === 'mem') vivo.current.onMemoria(h.id)
        else vivo.current.onCampo(null)
      }
    }
    const rueda = (e: WheelEvent) => {
      e.preventDefault(); cam.giro = false
      const f = Math.exp(e.deltaY * 0.0015)
      if (tresD) cam.dist = Math.min(Math.max(cam.dist * f, extension * 0.6), extension * 8)
      else {
        const p = pos(e)
        const wx = (p.x - W / 2) / cam.k - cam.ox, wy = (p.y - H / 2) / cam.k - cam.oy
        cam.k = Math.min(Math.max(cam.k / f, 0.5), 60)
        cam.ox = (p.x - W / 2) / cam.k - wx; cam.oy = (p.y - H / 2) / cam.k - wy
      }
    }
    const doble = () => { encuadrar() }
    const salir = () => { if (!abajo) hover = null }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointerleave', salir)
    canvas.addEventListener('wheel', rueda, { passive: false })
    canvas.addEventListener('dblclick', doble)

    // Verificación agéntica (dev o ?debug=1): dónde cae cada campo en pantalla, para hacer clic sin cabeza.
    const w = window as unknown as Record<string, unknown>
    if (process.env.NODE_ENV !== 'production' || new URLSearchParams(window.location.search).get('debug') === '1') {
      w.__camposPos = (id: string) => { const x = porCampo.get(id); if (!x) return null; const r = canvas.getBoundingClientRect(); return { x: r.left + x.sx, y: r.top + x.sy } }
      w.__camposDebug = () => ({ vista, campos: campos.length, memorias: mems.length, lazos: lazos.length, pulsos: pulsos.length, camara: { ...cam } })
      w.__camposGiro = (on: boolean) => { cam.giro = on }
    }

    return () => {
      parar = true; cancelAnimationFrame(raf); ro.disconnect()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointerleave', salir)
      canvas.removeEventListener('wheel', rueda)
      canvas.removeEventListener('dblclick', doble)
    }
  }, [modelo, vista])

  return <canvas ref={ref} className="block h-full w-full touch-none" style={{ cursor: vista === '3d' ? 'grab' : 'move' }}
    aria-label={`Tus ${modelo.campos.length} campos del conocimiento y las ${modelo.memorias.length} memorias que los alimentan`} role="img" />
}

export default CamposLienzo

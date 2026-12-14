'use client'
/**
 * Teleprompter (fase 3, 7 dic 2026): pantalla completa con el texto Limpio (`textoLimpio`: solo la voz del dueño), letra
 * grande y desplazamiento automático a la velocidad que se lee (palabras por minuto → px/s según la altura del texto).
 * Escritorio: espacio pausa, + / − (o ↑ ↓) velocidad, ← → párrafo, [ ] letra, M espejo, Esc sale.
 * Teléfono: tocar pausa, deslizar de lado cambia la velocidad, arrastrar de arriba abajo desplaza a mano.
 * La velocidad, la letra y el espejo se recuerdan en este equipo.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FlipHorizontal2, Minus, Pause, Play, Plus, X } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { textoLimpio } from '../../../limpio'
import { ajustarLetra, ajustarPpm, avanzar, contarPalabras, gestoTeleprompter, mmss, pxPorSegundo, restante, teclaTeleprompter, type AccionTeleprompter } from './logica'
import s from './f34.module.css'

const GUARDADO = 'arbrain.teleprompter'
interface Ajustes { ppm: number; letra: number; espejo: boolean }
const leer = (): Ajustes => {
  try { const j = JSON.parse(localStorage.getItem(GUARDADO) ?? '{}') as Partial<Ajustes>; return { ppm: j.ppm ?? 140, letra: j.letra ?? 48, espejo: !!j.espejo } }
  catch { return { ppm: 140, letra: 48, espejo: false } }
}

export function Teleprompter({ texto, cerrar }: { texto: string; cerrar: () => void }) {
  const parrafos = useMemo(() => textoLimpio(texto).split('\n\n').filter(Boolean), [texto])
  const palabras = useMemo(() => parrafos.reduce((n, p) => n + contarPalabras(p), 0), [parrafos])
  const [aj, setAj] = useState<Ajustes>(() => (typeof window === 'undefined' ? { ppm: 140, letra: 48, espejo: false } : leer()))
  const [corriendo, setCorriendo] = useState(false)
  const [quedan, setQuedan] = useState<number | null>(null)
  const caja = useRef<HTMLDivElement>(null), hoja = useRef<HTMLDivElement>(null), raiz = useRef<HTMLDivElement>(null)
  const vivo = useRef({ corriendo, ppm: aj.ppm }); vivo.current = { corriendo, ppm: aj.ppm }
  const cerrarRef = useRef(cerrar); cerrarRef.current = cerrar

  useEffect(() => { try { localStorage.setItem(GUARDADO, JSON.stringify(aj)) } catch { /* sin almacenamiento */ } }, [aj])

  // pantalla completa al abrir (si el navegador deja) y sin desplazar lo de atrás
  useEffect(() => {
    const el = raiz.current
    // En pantalla completa, Safari/WebKit se quedan el Esc para salir de ella y la página no recibe la tecla:
    // si el sistema sale de pantalla completa (Esc, gesto), el teleprompter se cierra con ella.
    let entro = false
    const cambio = () => { if (document.fullscreenElement === el) entro = true; else if (entro) cerrarRef.current() }
    document.addEventListener('fullscreenchange', cambio)
    el?.requestFullscreen?.().catch(() => {})
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('fullscreenchange', cambio)
      document.body.style.overflow = antes; if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [])

  // el motor: cada cuadro avanza pps × dt
  useEffect(() => {
    let previo = performance.now(), cuadro = 0, resto = 0, n = 0
    const paso = (ahora: number) => {
      const c = caja.current, h = hoja.current
      const dt = (ahora - previo) / 1000; previo = ahora
      if (c && h) {
        const maximo = c.scrollHeight - c.clientHeight
        const pps = pxPorSegundo(vivo.current.ppm, h.offsetHeight, palabras)
        if (vivo.current.corriendo) {
          // scrollTop redondea: se acumula lo fraccionario para que a baja velocidad no se quede quieto
          resto += pps * dt
          const entero = Math.trunc(resto)
          if (entero) { c.scrollTop = avanzar(c.scrollTop, 1, entero, maximo); resto -= entero }
          if (c.scrollTop >= maximo - 1) setCorriendo(false)
        }
        if (++n % 30 === 0) setQuedan(restante(c.scrollTop, maximo, pps))
      }
      cuadro = requestAnimationFrame(paso)
    }
    cuadro = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(cuadro)
  }, [palabras])

  // ← → : el párrafo anterior o el siguiente queda en la guía (la guía está donde termina el relleno de arriba de la caja)
  const saltar = useCallback((dir: 1 | -1) => {
    const c = caja.current, h = hoja.current
    if (!c || !h) return
    const guia = parseFloat(getComputedStyle(c).paddingTop) || 0
    const ps = Array.from(h.children) as HTMLElement[]
    const actual = c.scrollTop + guia + 2
    const destino = dir > 0 ? ps.find(p => p.offsetTop > actual) : [...ps].reverse().find(p => p.offsetTop < actual - 4)
    c.scrollTo({ top: destino ? Math.max(0, destino.offsetTop - guia) : dir > 0 ? c.scrollHeight : 0, behavior: 'smooth' })
  }, [])

  const hacer = useCallback((a: AccionTeleprompter) => {
    if (a === 'pausa') setCorriendo(v => !v)
    else if (a === 'mas') setAj(x => ({ ...x, ppm: ajustarPpm(x.ppm, 1) }))
    else if (a === 'menos') setAj(x => ({ ...x, ppm: ajustarPpm(x.ppm, -1) }))
    else if (a === 'letraMas') setAj(x => ({ ...x, letra: ajustarLetra(x.letra, 1) }))
    else if (a === 'letraMenos') setAj(x => ({ ...x, letra: ajustarLetra(x.letra, -1) }))
    else if (a === 'espejo') setAj(x => ({ ...x, espejo: !x.espejo }))
    else if (a === 'atras') saltar(-1)
    else if (a === 'adelante') saltar(1)
    else if (a === 'salir') cerrar()
  }, [cerrar, saltar])

  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return
      const a = teclaTeleprompter(ev.key)
      if (!a) return
      ev.preventDefault(); ev.stopPropagation()
      hacer(a)
    }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [hacer])

  // gestos: tocar pausa; deslizar de lado, velocidad
  const toque = useRef<{ x: number; y: number; t: number } | null>(null)
  const alTocar = (ev: React.PointerEvent) => { if (ev.pointerType !== 'mouse') toque.current = { x: ev.clientX, y: ev.clientY, t: performance.now() } }
  const alSoltar = (ev: React.PointerEvent) => {
    const t = toque.current; toque.current = null
    if (!t) return
    const g = gestoTeleprompter(ev.clientX - t.x, ev.clientY - t.y, performance.now() - t.t)
    if (g.accion === 'pausa') setCorriendo(v => !v)
    else if (g.accion === 'velocidad' && g.pasos) setAj(x => ({ ...x, ppm: ajustarPpm(x.ppm, g.pasos) }))
  }

  return createPortal(<div ref={raiz} className={s.teleprompter} role="dialog" aria-modal="true" aria-label={tr('Teleprompter')} data-teleprompter>
    <div ref={caja} className={s.tpCaja} onPointerDown={alTocar} onPointerUp={alSoltar} onDoubleClick={() => setCorriendo(v => !v)}>
      <div className={s.tpGuia} aria-hidden />
      <div ref={hoja} className={s.tpTexto} data-espejo={aj.espejo || undefined} style={{ fontSize: aj.letra }}>
        {parrafos.length ? parrafos.map((p, i) => <p key={i}>{p}</p>) : <p className={s.tpVacio}>{tr('No hay texto para leer: el teleprompter muestra solo tu voz (lo que deja Limpio).')}</p>}
      </div>
    </div>
    <div className={s.tpBarra} onPointerDown={ev => ev.stopPropagation()}>
      <button type="button" className={s.tpBoton} onClick={() => setCorriendo(v => !v)} aria-label={corriendo ? tr('Pausar') : tr('Reproducir')} data-tp-pausa>
        {corriendo ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
      </button>
      <span className={s.tpGrupo}>
        <button type="button" className={s.tpBoton} onClick={() => hacer('menos')} aria-label={tr('Más lento')}><Minus size={16} aria-hidden /></button>
        <span className={s.tpDato} data-tp-ppm>{tr('{ppm} ppm', { ppm: aj.ppm })}</span>
        <button type="button" className={s.tpBoton} onClick={() => hacer('mas')} aria-label={tr('Más rápido')}><Plus size={16} aria-hidden /></button>
      </span>
      <span className={s.tpGrupo}>
        <button type="button" className={s.tpBoton} onClick={() => hacer('letraMenos')} aria-label={tr('Letra más chica')}>A-</button>
        <button type="button" className={s.tpBoton} onClick={() => hacer('letraMas')} aria-label={tr('Letra más grande')}>A+</button>
      </span>
      <button type="button" className={s.tpBoton} aria-pressed={aj.espejo} onClick={() => hacer('espejo')} aria-label={tr('Espejo')} title={tr('Espejo')}><FlipHorizontal2 size={16} aria-hidden /></button>
      {quedan != null && Number.isFinite(quedan) && <span className={s.tpDato}>{tr('quedan {t}', { t: mmss(quedan) })}</span>}
      <button type="button" className={`${s.tpBoton} ${s.tpCerrar}`} onClick={cerrar} aria-label={tr('Cerrar teleprompter')}><X size={18} aria-hidden /></button>
    </div>
  </div>, document.body)
}

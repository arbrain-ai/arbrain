'use client'
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, Expand, Minus, PanelLeft, Plus, Scan } from 'lucide-react'
import { useBarras } from '@/shared/stores/barras-store'
import { useLayoutStore } from '@/shared/stores/layout-store'
import { tr } from '@/shared/i18n'
import { textoConAtajos, useEsMac } from '@/shared/navigation/teclas-plataforma'
import { bannerCuenta, useAccountStore } from '../stores/account-store'
import { cuentaReciente } from '../lib/recientes-cuentas'
import { esEdicionCliente } from '@/lib/edicion'
import { escalaRect, fijarScroll } from '../lib/desplazar'
import { BotonOtroMonitor } from './BotonOtroMonitor'
import s from './explorar.module.css'

type Recurso = { ruta?: string; url: string; nombre: string; descarga?: string; imagen?: boolean }
type Imagen = { url: string; nombre: string }
type Seleccion = { id: string; recurso?: Recurso; galeria?: { fotos: Imagen[]; indice: number } }
type Explorador = {
  seleccion: Seleccion | null
  abrir: (vista: Seleccion, boton?: HTMLElement) => void
  volver: () => void
  /** Avisa justo antes de cerrar la vista, mientras sigue pintada. Devuelve cómo darse de baja. */
  antesDeVolver: (fn: () => void) => () => void
}
const Contexto = createContext<Explorador | null>(null)
export const useExplorador = () => useContext(Contexto)
export const abrirArchivo = (recurso: Recurso): Seleccion => ({ id: 'archivo', recurso })

// Solo las miniaturas registradas del mensaje (o del borrador), en su orden visible.
// El original puede ser distinto de la miniatura. El índice lo da el botón, incluso con URL repetida.
const originales = new WeakMap<HTMLButtonElement, Imagen>()
export function miniatura(explorar: Explorador | null, foto: Imagen, sinChat: () => void) {
  return {
    'data-miniatura-chat': '',
    ref: (boton: HTMLButtonElement | null) => { if (boton) originales.set(boton, foto) },
    onClick: (e: MouseEvent<HTMLButtonElement>) => {
      if (!explorar) return sinChat()
      const boton = e.currentTarget
      const grupo = boton.closest('[data-msg-id],[data-chat-composer]')
      const botones = grupo ? Array.from(grupo.querySelectorAll<HTMLButtonElement>('button[data-miniatura-chat]'))
        .filter(b => originales.has(b) && b.closest('[data-msg-id],[data-chat-composer]') === grupo) : [boton]
      const fotos = botones.map(b => originales.get(b)!)
      explorar.abrir({ id: 'galeria', galeria: { fotos, indice: botones.indexOf(boton) } }, boton)
    },
  }
}

// Una sola caja, un solo hilo. Se conserva la posición del mensaje, incluso si cambió
// el ancho de lectura al entrar, o si el lector avanzó por debajo de la vista.
export function EspacioChat({ children, hilo, sesion, alExplorar }: {
  alExplorar: (activo: boolean) => void
  children: ReactNode; hilo: RefObject<HTMLDivElement | null>; sesion: string
}) {
  const [seleccion, elegir] = useState<Seleccion | null>(null)
  const [ultimo, recordar] = useState<Seleccion | null>(null)
  const avisos = useRef(new Set<() => void>())
  const volver = useCallback(() => {
    for (const fn of avisos.current) fn()
    elegir(null)
  }, [])
  const antesDeVolver = useCallback((fn: () => void) => {
    avisos.current.add(fn)
    return () => { avisos.current.delete(fn) }
  }, [])
  const origen = useRef<HTMLElement | null>(null)
  const posicion = useRef<{ top: number; nodo?: HTMLElement; distancia: number } | null>(null)
  const abrir = useCallback((vista: Seleccion, boton?: HTMLElement) => {
    const el = hilo.current
    if (el && !posicion.current) {
      origen.current = boton ?? document.activeElement as HTMLElement
      const { top: y, bottom } = el.getBoundingClientRect()
      const mensaje = origen.current?.closest<HTMLElement>('[data-msg-id]')
      const rect = mensaje?.getBoundingClientRect()
      const nodo = mensaje && rect && rect.bottom > y && rect.top < bottom ? mensaje :
        Array.from(el.querySelectorAll<HTMLElement>('[data-msg-id]')).find(n => n.getBoundingClientRect().bottom > y)
      el.style.overflowAnchor = 'none'
      posicion.current = { top: el.scrollTop, nodo, distancia: nodo ? nodo.getBoundingClientRect().top - y : 0 }
    }
    elegir(vista)
    if (vista.id === 'archivo' || vista.id === 'demo') recordar(vista)
  }, [hilo])
  useLayoutEffect(() => {
    elegir(null); recordar(null); posicion.current = null
    hilo.current?.style.removeProperty('overflow-anchor')
  }, [sesion, hilo])
  const activo = !!seleccion
  useLayoutEffect(() => alExplorar(activo), [activo, alExplorar])
  useLayoutEffect(() => {
    const el = hilo.current
    if (!el) return
    const area = el.closest<HTMLElement>('.chat-area')!
    if (!activo) {
      delete area.dataset.explorando
      const p = posicion.current
      if (p) {
        const restaurar = () => {
          const destino = p.nodo?.isConnected
            ? el.scrollTop + (p.nodo.getBoundingClientRect().top - el.getBoundingClientRect().top - p.distancia) / escalaRect(el)
            : p.top
          fijarScroll(el, destino)
        }
        posicion.current = null
        const foco = origen.current
        if (foco?.isConnected) foco.focus({ preventScroll: true })
        restaurar()
        // Después de desmontar la vista se vuelven a medir los mensajes diferidos,
        // el redactor y el ancho de la columna. Soltar en cuanto el usuario intervenga.
        const cambios = new ResizeObserver(restaurar)
        cambios.observe(el)
        if (p.nodo?.parentElement) cambios.observe(p.nodo.parentElement)
        const eventos = new AbortController()
        const frame = requestAnimationFrame(restaurar)
        const soltar = () => {
          cancelAnimationFrame(frame)
          clearTimeout(fin)
          cambios.disconnect()
          eventos.abort()
          el.style.removeProperty('overflow-anchor')
        }
        const fin = window.setTimeout(soltar, 500)
        for (const nombre of ['wheel','touchstart','pointerdown','keydown']) {
          window.addEventListener(nombre, soltar, { capture: true, passive: true, signal: eventos.signal })
        }
        el.addEventListener('scroll', restaurar, { signal: eventos.signal })
        return soltar
      }
      return
    }
    area.dataset.explorando = ''
    // Un atajo o el botón del panel siempre tienen efecto, aun con las columnas apartadas.
    const panel = useLayoutStore.subscribe((nuevo, previo) => {
      if (nuevo.panelDerechoOpen !== previo.panelDerechoOpen) volver()
    })
    const lateral = useBarras.subscribe((nuevo, previo) => {
      if (nuevo.conversaciones !== previo.conversaciones) volver()
    })
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.fullscreenElement ||
        document.querySelector('[role="dialog"],[role="menu"],[data-pantalla="true"]')) return
      e.preventDefault()
      volver()
    }
    document.addEventListener('keydown', escape)
    return () => { panel(); lateral(); document.removeEventListener('keydown', escape); delete area.dataset.explorando }
  }, [activo, hilo, volver, sesion])
  const valor = useMemo(() => ({ seleccion, abrir, volver, antesDeVolver }), [seleccion, abrir, volver, antesDeVolver])
  return <Contexto.Provider value={valor}><Ultimo.Provider value={ultimo}>{children}</Ultimo.Provider></Contexto.Provider>
}
const Ultimo = createContext<Seleccion | null>(null)
export const useUltimo = () => useContext(Ultimo)

export function CuentaChat() {
  const cuenta = useAccountStore(st => st.account)
  if (cuenta === 'default') return null
  // Edición cliente: el nombre del proveedor, sin plan (no se sabe cuál paga) ni los apodos de las cuentas del dueño.
  if (esEdicionCliente()) {
    const { etiqueta, corta } = cuentaReciente(cuenta)
    return <small className={s.cuenta} title={etiqueta} aria-label={tr('Cuenta') + ' ' + etiqueta}>{cuenta === 'codex' ? etiqueta : corta}</small>
  }
  const detalle = cuenta === 'yt' || cuenta === 'bro' ? bannerCuenta(cuenta) : cuenta === 'codex' ? 'OpenAI · ChatGPT Pro' : cuenta
  return <small className={s.cuenta} title={detalle} aria-label={tr('Cuenta') + ' ' + cuenta + ' · ' + detalle}>{cuenta === 'bro' ? 'bro-claude' : cuenta}</small>
}

// Al ampliar una pieza desaparece el botón lateral del shell. Mantener el acceso solo entonces.
export function AccesoConversaciones() {
  const { seleccion, volver } = useExplorador()!
  const mac = useEsMac()
  if (!seleccion) return null
  return <button className={s.izquierda} aria-label={tr('Mostrar las conversaciones')} title={textoConAtajos(tr('Mostrar las conversaciones (⌘⇧B)'), mac)} onClick={() => {
    volver()
    if (!useBarras.getState().conversaciones) useBarras.getState().alternarConversaciones()
  }}><PanelLeft size={18} /></button>
}

// El propio nodo se agranda, sin portal ni segunda instancia de video, documento o gráfica.
// El hueco reservado mantiene el alto del hilo. El escenario es el único bloque de
// referencia fijo y deja fuera los controles de voz y la caja.
// `alTocar`: tocar la superficie de la pieza (no sus mandos) la amplía. El botón discreto da el mismo paso con teclado.
const MANDOS = 'input,button,a,select,textarea,label,summary,details,[role=slider],[contenteditable],[tabindex]'
export function Explorable({ titulo, children, externo = false, alTocar = false }: { titulo: string; children: ReactNode; externo?: boolean; alTocar?: boolean }) {
  const ctx = useExplorador()
  const id = useId(), caja = useRef<HTMLDivElement>(null), salir = useRef<HTMLButtonElement>(null)
  const desplazamiento = useRef({ left: 0, top: 0 })
  const lienzo = useRef<HTMLDivElement>(null)
  const [alto, reservar] = useState(0), [zoom, escala] = useState(100)
  const activo = externo || ctx?.seleccion?.id === id
  useLayoutEffect(() => {
    if (!activo || !ctx || !caja.current) return
    const el = caja.current
    const padres: HTMLElement[] = []
    let nodo: HTMLElement | null = el
    while (nodo && !nodo.hasAttribute('data-escenario')) {
      for (const otro of Array.from(nodo.parentElement?.children ?? [])) {
        if (otro !== nodo && otro instanceof HTMLElement && !otro.inert) { otro.inert = true; padres.push(otro) }
      }
      nodo = nodo.parentElement
    }
    const guardado = desplazamiento.current
    lienzo.current?.scrollTo(guardado)
    const frame = requestAnimationFrame(() => lienzo.current?.scrollTo(guardado))
    salir.current?.focus({ preventScroll: true })
    // El evento scroll llega un cuadro después: bajo carga puede no haber llegado al volver.
    // Se lee la posición real antes de que el lienzo deje de ser una vista con desplazamiento.
    const guardar = () => {
      const l = lienzo.current
      if (l) desplazamiento.current = { left: l.scrollLeft, top: l.scrollTop }
    }
    const soltar = ctx.antesDeVolver(guardar)
    return () => {
      soltar()
      cancelAnimationFrame(frame)
      for (const otro of padres) otro.inert = false
      if (!externo) queueMicrotask(() => {
        el.querySelector<HTMLElement>('[data-explorar]')?.focus({ preventScroll: true })
      })
    }
  }, [activo, ctx, externo])
  const ampliarBoton = useRef<HTMLButtonElement>(null)
  const ampliar = useCallback((boton: HTMLElement) => {
    if (!ctx || !caja.current) return
    reservar(caja.current.offsetHeight); ctx.abrir({ id }, boton)
  }, [ctx, id])
  const tocar = useCallback((e: MouseEvent<HTMLDivElement>) => {
    if (activo || !alTocar || e.defaultPrevented || e.button !== 0 || !ampliarBoton.current) return
    const mando = (e.target as Element).closest(MANDOS)
    if (mando && e.currentTarget.contains(mando)) return
    if (window.getSelection()?.toString()) return
    ampliar(ampliarBoton.current)
  }, [activo, alTocar, ampliar])
  const cerrar = ctx?.volver
  useEffect(() => {
    if (activo && !externo) {
      const elemento = caja.current
      return () => { if (!elemento?.isConnected) cerrar?.() }
    }
  }, [activo, externo, cerrar])
  if (!ctx) return <>{children}</>
  return <div style={activo && !externo ? { height: alto } : undefined}>
    <div ref={caja} className={activo ? s.ampliado : s.normal} data-en-uso={activo || undefined} data-vista-amplia={activo || undefined}>
      <div className={s.barra} data-tts-exclude>
        {activo ? <>
          <button key="volver" ref={salir} onClick={ctx.volver} aria-label={tr('Volver a conversar')} title={tr('Volver a conversar (Esc)')}><ArrowLeft size={17} /><span>{tr('Volver')}</span></button>
          <b>{titulo}</b>
          {externo && ctx.seleccion?.recurso?.ruta && <BotonOtroMonitor ruta={ctx.seleccion.recurso.ruta}
            nombre={ctx.seleccion.recurso.nombre} url={ctx.seleccion.recurso.url} alAbrir={ctx.volver} />}
          <button aria-label={tr('Alejar')} disabled={zoom <= 50} onClick={() => escala(zoom - 25)}><Minus size={16} /></button>
          <button aria-label={tr('Restablecer zoom')} onClick={() => escala(100)}><Scan size={14} />{zoom}%</button>
          <button aria-label={tr('Acercar')} disabled={zoom >= 300} onClick={() => escala(zoom + 25)}><Plus size={16} /></button>
        </> : <button key="explorar" ref={ampliarBoton} data-explorar aria-label={tr('Ampliar') + ' · ' + titulo} title={tr('Ampliar')}
          onClick={e => ampliar(e.currentTarget)}><Expand size={14} aria-hidden /></button>}
      </div>
      <div data-scroll-region ref={lienzo} onClick={tocar} data-al-tocar={!activo && alTocar || undefined} onScroll={e => {
        if (activo) desplazamiento.current = { left: e.currentTarget.scrollLeft, top: e.currentTarget.scrollTop }
      }} className={activo ? s.lienzo : undefined} tabIndex={activo ? 0 : undefined} role={activo ? 'region' : undefined} aria-label={activo ? titulo : undefined}>
        <div style={activo ? { width: zoom + '%', height: zoom + '%', marginInline: 'auto' } : undefined}>
          <div className={activo ? s.pieza : undefined} style={activo ? {
            width: 10000 / zoom + '%', height: 10000 / zoom + '%', transformOrigin: 'top left',
            transform: zoom === 100 ? undefined : 'scale(' + zoom / 100 + ')',
          } : undefined}>{children}</div>
        </div>
      </div>
    </div>
  </div>
}

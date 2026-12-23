'use client'

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { PopoverAnclado } from '@/shared/components/PopoverAnclado'
import { Zap } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { VELOCIDADES } from '../lib/velocidades'
import { BTN_VELOCIDAD, GESTOS_LECTOR } from './AudioBarChrome'

const etiqueta = (v: number) => v + '×'

/** La barra mantiene su ancho al abrir. El menú vive fuera del área recortada del hilo. */
export function VelocidadAudio({ valor, elegir }: { valor: number; elegir: (n: number) => void }) {
  const id = useId()
  const boton = useRef<HTMLButtonElement>(null)
  const devolverFoco = useRef<HTMLElement | null>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [abierto, abrir] = useState(false)
  const [nativo, usarNativo] = useState(false)
  const nombre = tr('Velocidad {valor}', { valor: etiqueta(valor) })
  // El lector flotante del Mac vive en una ventana de una sola fila.
  useLayoutEffect(() => { usarNativo(!!boton.current?.closest('.lector-pastilla')) }, [])

  function cerrar() {
    abrir(false)
    const destino = devolverFoco.current?.isConnected ? devolverFoco.current : boton.current
    destino?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    const ancla = boton.current, lista = menu.current
    if (!abierto || !ancla || !lista) return
    function fuera(e: Event) {
      if (!e.composedPath().includes(ancla!) && !e.composedPath().includes(lista!)) abrir(false)
    }
    // La pastilla permite seguir escribiendo. Si el gesto empezó en el
    // borrador, devolver allí el cursor al elegir o cancelar la velocidad.
    const escribiendo = document.activeElement instanceof HTMLTextAreaElement
    devolverFoco.current = escribiendo && ancla.closest('[data-lector-chat], [data-barra-fija]')
      ? document.activeElement as HTMLElement : null
    const activa = lista.querySelector<HTMLButtonElement>('[aria-checked=true]') ?? lista.querySelector('button')
    // En el teléfono, sacar el foco de la caja baja el teclado y mueve toda la pantalla: ahí se elige con el dedo.
    if (!escribiendo || !ancla.closest('[data-barra-fija]')) activa?.focus({ preventScroll: true })
    activa?.scrollIntoView({ block: 'nearest' })
    document.addEventListener('pointerdown', fuera, true)
    document.addEventListener('focusin', fuera, true)
    return () => {
      document.removeEventListener('pointerdown', fuera, true)
      document.removeEventListener('focusin', fuera, true)
    }
  }, [abierto])

  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    e.stopPropagation()
    if (e.key === 'Tab') { cerrar(); return }
    if (e.key === 'Escape') { e.preventDefault(); cerrar(); return }
    const opciones = Array.from(e.currentTarget.querySelectorAll('button'))
    const i = opciones.indexOf(document.activeElement as HTMLButtonElement)
    const columnas = opciones.filter(o => o.offsetTop === opciones[0].offsetTop).length
    const destino: Record<string, number> = {
      ArrowRight:i+1, ArrowLeft:i-1, ArrowDown:i+columnas, ArrowUp:i-columnas, Home:0, End:opciones.length-1,
    }
    if (Object.hasOwn(destino, e.key)) {
      e.preventDefault()
      opciones[(destino[e.key] + opciones.length) % opciones.length].focus()
    }
  }

  const cara = <><Zap size={12} aria-hidden />{etiqueta(valor)}</>
  const clase = BTN_VELOCIDAD + ' lector-velocidad'
  if (nativo) return <label className={clase}>
    {cara}
    <select aria-label={nombre} value={valor} onChange={e => elegir(Number(e.target.value))}>
      {VELOCIDADES.map(v => <option key={v} value={v}>{etiqueta(v)}</option>)}
    </select>
  </label>
  return <>
    <button ref={boton} type="button" className={clase} title={tr('Velocidad')} aria-label={nombre}
      aria-controls={abierto ? id : undefined} aria-expanded={abierto} aria-haspopup="menu"
      onClick={() => abrir(!abierto)}
      onKeyDown={e => {
        if (e.metaKey || e.ctrlKey || e.altKey) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); abrir(true) }
        if (abierto && e.key === 'Escape') { e.preventDefault(); cerrar() }
        e.stopPropagation()
      }}>{cara}</button>
    {abierto && (
      <PopoverAnclado ancla={boton} panelRef={menu} ancho={302} alinear="centro" hojaEnMovil={false} id={id} className="lector-velocidades" role="menu" aria-label={tr('Velocidad')}
        data-tts-exclude onMouseDown={GESTOS_LECTOR.onMouseDown} onKeyDown={teclas}>
        <div className="lector-superficie">
          <div data-popover-scroll className="lector-opciones">
            <div data-ritmos>
              {VELOCIDADES.map(v => <button key={v} type="button" role="menuitemradio" aria-checked={valor===v}
                tabIndex={valor===v ? 0 : -1} onClick={() => { if (v !== valor) elegir(v); cerrar() }}>
                {etiqueta(v)}
              </button>)}
            </div>
          </div>
        </div>
      </PopoverAnclado>)}
  </>
}

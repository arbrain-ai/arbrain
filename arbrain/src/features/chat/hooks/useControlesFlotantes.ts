'use client'
import { useEffect, useState } from 'react'
import { INICIAL, alDesplazar, alEscribir, type EstadoControles } from '../lib/controles-flotantes'
import { escritoPorElPrograma } from '../lib/desplazar'

const HILO = '[data-arbrain-scroll=chat]'
const CAJA = '.msg-composer textarea'
/** La barra del lector vive junto a la cabecera, en el shell; la del audio de un mensaje, sobre el hilo. */
const hayBarra = (hilo: HTMLElement) => !!document.querySelector('[data-chat-movil]')?.nextElementSibling?.hasAttribute('data-barra-fija') ||
  Array.from(hilo.closest('.chat-area')?.children ?? []).some(n => n.hasAttribute('data-barra-fija'))

/**
 * Cablea `controles-flotantes.ts` al hilo y a la caja del chat. Escucha en `document` (el scroll no burbujea, pero sí se
 * captura) para no depender de cuándo monta el hilo. Deja el resultado en `<html data-controles-chat>`: el hilo lo usa
 * para desvanecer su borde superior solo mientras los controles se ven (espacio-chat.css). Valores: `visibles`,
 * `cedidos` y, con el chat tapado por una pestaña del panel, `tapados`.
 */
export function useControlesFlotantes(activo: boolean, tapado = false): { visibles: boolean; escribiendo: boolean } {
  const [estado, setEstado] = useState({ visibles: true, escribiendo: false })
  // El chat sigue montado bajo una pestaña del panel (teléfono): `tapados` (21 dic 2026). La señal no se retira, para
  // que el hilo conserve el relleno superior de los controles. Si lo perdiera, su caja cambiaría por dentro además de
  // bajar los 44 px de la fila de pestañas, y cada motor recoloca el scroll a su manera. Con el relleno quieto la caja
  // solo se traslada y el scroll no cambia en ningún motor.
  useEffect(() => {
    if (activo || !tapado) return
    const raiz = document.documentElement
    raiz.dataset.controlesChat = 'tapados'
    return () => { if (raiz.dataset.controlesChat === 'tapados') delete raiz.dataset.controlesChat }
  }, [activo, tapado])
  useEffect(() => {
    if (!activo) return
    let e: EstadoControles = INICIAL
    const raiz = document.documentElement
    // La señal se pone ANTES de leer el hilo. Al volver del panel, `tapados` acaba de retirarse; leer `scrollTop` sin
    // señal obliga a acomodar el hilo sin su relleno por un instante, y WebKit recoloca el scroll en ese acomodo
    // (medido: 732 → 688 → 732 a media conversación; a menos de 44 px del principio se quedaba en 0, 13 px corrido).
    raiz.dataset.controlesChat ??= 'visibles'
    const publicar = (s: EstadoControles) => {
      e = s
      raiz.dataset.controlesChat = s.visibles ? 'visibles' : 'cedidos'
      const ahora = escribiendo()
      setEstado(v => v.visibles === s.visibles && v.escribiendo === ahora ? v : { visibles: s.visibles, escribiendo: ahora })
    }
    // «Escribiendo» = la caja con foco en una pantalla táctil (teclado en pantalla). Con teclado externo el alto no
    // cambia y los controles no estorban: se quedan.
    const escribiendo = () => {
      const a = document.activeElement
      if (!(a instanceof HTMLElement) || !a.matches(CAJA)) return false
      const vv = window.visualViewport
      return !!vv && window.innerHeight - vv.height > 120
    }
    const hilo = document.querySelector<HTMLElement>(HILO)
    if (hilo) e = { ...INICIAL, top: hilo.scrollTop, alto: hilo.clientHeight, total: hilo.scrollHeight }
    publicar(alEscribir(e, escribiendo()))
    // Al entrar (abrir el chat, volver del panel) el hilo se recoloca solo durante unos cuadros: eso no es lectura.
    const asentado = performance.now() + 450
    const alScroll = (ev: Event) => {
      const t = ev.target
      if (!(t instanceof HTMLElement) || !t.matches(HILO)) return
      if (performance.now() < asentado) { e = { ...e, top: t.scrollTop, alto: t.clientHeight, total: t.scrollHeight, acumulado: 0 }; return }
      const s = alDesplazar(e, { top: t.scrollTop, max: t.scrollHeight - t.clientHeight, alto: t.clientHeight, total: t.scrollHeight, escribiendo: escribiendo(), programa: escritoPorElPrograma(t), fijos: hayBarra(t) })
      if (s.visibles !== e.visibles) publicar(s); else e = s
    }
    const alFoco = () => publicar(alEscribir(e, escribiendo()))
    // El teclado termina de subir después del foco: se vuelve a leer cuando cambia el alto visible.
    const vv = window.visualViewport
    document.addEventListener('scroll', alScroll, { capture: true, passive: true })
    document.addEventListener('focusin', alFoco)
    document.addEventListener('focusout', alFoco)
    vv?.addEventListener('resize', alFoco)
    return () => {
      document.removeEventListener('scroll', alScroll, { capture: true })
      document.removeEventListener('focusin', alFoco)
      document.removeEventListener('focusout', alFoco)
      vv?.removeEventListener('resize', alFoco)
      delete raiz.dataset.controlesChat
    }
  }, [activo])
  return estado
}

import { useId, useLayoutEffect, useRef, type ComponentProps, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { GripVertical } from 'lucide-react'
import { vistaDe, zoomDe } from '@/shared/components/PopoverAnclado'
import { aCss } from '@/shared/lib/popover-anclado'
import { tr } from '@/shared/i18n'
import { fijarScroll } from '../lib/desplazar'
import { aPreferencia, areaLector, dentroDe, desdePreferencia, limitar, recorridoLector, type Punto } from '../lib/limite-lector'
import { GESTOS_LECTOR, type AudioBarFrame } from './AudioBarChrome'

// Tableta y escritorio. En el teléfono el lector es la barra fija (LectorFijo): aquí nada se coloca para él.
const CLAVE = 'arbrain.lector.posicion'

function preferencia(): Punto | null {
  try {
    const p = JSON.parse(localStorage.getItem(CLAVE) ?? 'null')
    if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) return p
  } catch { /* Sin almacenamiento se puede seguir moviendo. */ }
  return null
}

/** Zonas seguras del equipo en px CSS de la pastilla. La hoja las deja resueltas en `scroll-margin`: en un elemento fijo
 *  no mueve nada y es la forma de leer env() desde aquí. */
function zonasSeguras(pastilla: HTMLElement, z: number) {
  const m = getComputedStyle(pastilla)
  const lado = (v: string) => Number.parseFloat(v) || 0
  return aCss({ top: lado(m.scrollMarginTop), right: lado(m.scrollMarginRight), bottom: lado(m.scrollMarginBottom), left: lado(m.scrollMarginLeft) }, z)
}

function instalar(pastilla: HTMLElement, asa: HTMLButtonElement, hilo: HTMLElement) {
  let elegida = preferencia()
  let arrastre: { id: number; origen: Punto; inicio: Punto } | null = null
  let movida = false
  let palabra: Element | null = null
  let registro: HTMLElement | null = null
  const area = hilo.closest('.chat-area')
  const vv = window.visualViewport
  const eventos = new AbortController()
  const op = { signal: eventos.signal }

  function guardar(p: Punto | null) {
    elegida = p
    try {
      if (p) localStorage.setItem(CLAVE, JSON.stringify(p))
      else localStorage.removeItem(CLAVE)
    } catch { /* Navegación privada. */ }
  }

  function colocar(destino?: Punto, guardarCambio = false) {
    if (arrastre && movida && !destino) return
    const z = zoomDe(pastilla)
    const vista = vistaDe(z), v = vista.visible
    const zona = areaLector(vista, zonasSeguras(pastilla, z))
    pastilla.style.maxWidth = zona.right - zona.left + 'px'
    const r = pastilla.getBoundingClientRect()
    const w = r.width / z, h = r.height / z
    const recorrido = recorridoLector(zona, { ancho: w, alto: h })
    const { left: izq, top: arriba, right: der, bottom: abajo } = recorrido
    const rect = (el: Element) => aCss(el.getBoundingClientRect(), z)
    const chat = rect(hilo)
    // En escritorio, primero el margen exterior del papel. En vertical cabe
    // junto a la identidad, entre ella y la tecla de conversaciones.
    let x = chat.right - w - 14, y = chat.top + 12
    if (elegida) {
      ({ x, y } = desdePreferencia(recorrido, elegida))
    } else if (!destino && (chat.right - chat.left <= 0 || chat.bottom - chat.top <= 0)) {
      // El chat no está a la vista: el lector espera al pie, centrado.
      x = izq + (der - izq) / 2
      y = abajo - 10
    } else if (!destino) {
      const columna = hilo.querySelector('.chat-prose')
      const identidad = area?.querySelector('[data-identidad-chat]')
      if (columna && x < rect(columna).right + 8 && identidad &&
          rect(identidad).left - chat.left >= w + 84 && chat.top - v.top >= h) {
        x = chat.left + 64
        y = (chat.top + v.top - h) / 2
      }
    }
    ;({ x, y } = dentroDe(recorrido, destino ?? { x, y }))
    if (guardarCambio) guardar(aPreferencia(recorrido, { x, y }))

    // Despejar temporalmente el compositor o la palabra, sin desplazar el hilo
    // ni reescribir la preferencia. El resaltado se mueve incluso entre párrafos.
    if (!arrastre || !movida) {
      const caja = area?.querySelector('.msg-composer')
      let tope = abajo
      if (caja) {
        const c = rect(caja)
        if (x < c.right && x + w > c.left) tope = Math.min(tope, c.top - h - 8)
      }
      y = limitar(y, arriba, tope)
      // La vista ampliada sustituye al papel. Reservar sus mandos (volver y zoom)
      // mientras esté abierta, sin cambiar dónde quedó el lector al volver.
      const visor = area?.hasAttribute('data-explorando') && area.querySelector('[data-vista-amplia] > [data-tts-exclude]')
      if (visor) {
        const barra = rect(visor)
        if (y < barra.bottom && y + h > barra.top) y = limitar(barra.bottom + 8, arriba, tope)
      } else if (palabra) {
        const p = rect(palabra)
        if (p.bottom > chat.top && p.top < chat.bottom && x < p.right && x + w > p.left &&
            y < p.bottom && y + h > p.top) {
          const antes = p.top - h - 8, despues = p.bottom + 8
          const minimo = elegida ? arriba : chat.top
          const cabeAntes = antes >= minimo && y - antes < despues - y
          y = limitar(cabeAntes || despues > tope ? antes : despues, arriba, tope)
        }
      } else if (registro?.isConnected && !destino) {
        // WebKit también puede enfocar el pliegue sin aplicar scroll-margin. Apartar solo
        // el lector, sin desplazar el párrafo ni cambiar la posición que eligió el usuario.
        const pasos = registro.querySelector('[data-linea-de-tiempo]')
        if (pasos && registro.querySelector('[data-revision-turno]')) {
          const p = rect(pasos)
          if (p.bottom > chat.top && p.top < chat.bottom && x < p.right && x + w > p.left &&
              y < p.bottom && y + h > p.top) {
            if (p.bottom + 8 <= tope) y = p.bottom + 8
            else if (p.top - h - 8 >= chat.top) y = p.top - h - 8
          }
        }
      }
    }
    pastilla.style.left = x + 'px'
    pastilla.style.top = y + 'px'
  }

  const ajustar = () => colocar()
  const observarPalabra = new MutationObserver(ajustar)
  const buscar = () => {
    const actual = hilo.querySelector('[data-lector-resaltado]')
    if (actual === palabra) return ajustar()
    observarPalabra.disconnect()
    palabra = actual
    if (palabra) observarPalabra.observe(palabra, { attributeFilter: ['style'] })
    ajustar()
  }
  const hijos = new MutationObserver(buscar)
  hijos.observe(hilo, { childList: true })
  if (area) hijos.observe(area, { attributeFilter: ['data-explorando'] })
  buscar()
  const dimensiones = new ResizeObserver(ajustar)
  dimensiones.observe(pastilla)
  dimensiones.observe(hilo)
  // Observar solo el último registro utilizado, incluso si la evaluación llega más tarde.
  hilo.addEventListener('click', e => {
    const turno = (e.target as Element).closest<HTMLElement>('[data-pliegue], [data-linea-viva]')?.closest<HTMLElement>('[data-rastro]')
    if (!turno || turno === registro) return
    if (registro) dimensiones.unobserve(registro)
    registro = turno
    dimensiones.observe(registro)
  }, { ...op, capture: true })
  window.addEventListener('resize', ajustar, op)
  window.addEventListener('arbrain:ui-zoom', ajustar, op)
  vv?.addEventListener('resize', ajustar, op)
  vv?.addEventListener('scroll', ajustar, op)
  hilo.addEventListener('scroll', ajustar, { ...op, passive: true })

  // 20 dic 2026 (Daniel: «arrastrable desde cualquier espacio libre además del asa»): el gesto nace en el asa o en
  // cualquier hueco de la pastilla que no sea un control (botón, enlace, deslizador, menú, texto del aviso).
  const CONTROL = 'button, a, input, select, textarea, [role=menu], [role=slider], .chat-prose'
  let capturo: HTMLElement = asa
  function tomar(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary || arrastre) return
    const enAsa = asa.contains(e.target as Node)
    if (!enAsa && (e.target as Element).closest?.(CONTROL)) return
    e.preventDefault()
    movida = false
    const r = pastilla.getBoundingClientRect()
    arrastre = { id: e.pointerId, inicio: { x: e.clientX, y: e.clientY }, origen: { x: r.left, y: r.top } }
    capturo = enAsa ? asa : pastilla
    try { capturo.setPointerCapture(e.pointerId) } catch { /* el dedo ya se fue */ }
  }
  // Soltar tras mover nunca activa lo que quede bajo el dedo: el clic que cierra un arrastre se descarta aquí, antes
  // de llegar a cualquier botón de la pastilla (el doble clic del asa para restablecer no viene de un arrastre).
  let recienMovida = false
  function descartarClic(e: MouseEvent) {
    if (!recienMovida) return
    recienMovida = false
    e.preventDefault()
    e.stopPropagation()
  }
  function mover(e: PointerEvent, soltar = false) {
    if (!arrastre || arrastre.id !== e.pointerId) return
    const dx = e.clientX - arrastre.inicio.x, dy = e.clientY - arrastre.inicio.y
    if (!movida && Math.hypot(dx, dy) < 4) return
    movida = true
    const z = zoomDe(pastilla)
    colocar({ x: (arrastre.origen.x + dx) / z, y: (arrastre.origen.y + dy) / z }, soltar)
  }
  function cancelar(e: PointerEvent) {
    if (arrastre?.id !== e.pointerId) return
    arrastre = null
    if (movida) { recienMovida = true; setTimeout(() => { recienMovida = false }, 350) }
    ajustar()
  }
  function soltar(e: PointerEvent) {
    mover(e, true)
    cancelar(e)
  }
  function restablecer() {
    guardar(null)
    ajustar()
  }
  function activar(e: MouseEvent) {
    // Doble clic en el asa o activación por tecnología asistiva.
    if (e.detail === 0 || (!movida && e.detail === 2)) restablecer()
  }
  function teclas(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    const paso = e.shiftKey ? 48 : 12
    const r = aCss(pastilla.getBoundingClientRect(), zoomDe(pastilla))
    const p = { x: r.left, y: r.top }
    switch (e.key) {
      case 'ArrowUp': p.y -= paso; break
      case 'ArrowDown': p.y += paso; break
      case 'ArrowLeft': p.x -= paso; break
      case 'ArrowRight': p.x += paso; break
      case 'Home': case 'Enter': case ' ': restablecer(); break
      default: return
    }
    e.preventDefault()
    e.stopPropagation()
    if (e.key.startsWith('Arrow')) colocar(p, true)
  }
  // El portal no tiene el scroll del chat como ancestro. Pasar el gesto
  // también al seguimiento, que cede el control a la mano al recibir rueda.
  function rueda(e: WheelEvent) {
    if (e.ctrlKey || !e.deltaY || (e.target as Element).closest('.chat-prose')) return
    e.preventDefault()
    hilo.dispatchEvent(new WheelEvent('wheel', { deltaY: e.deltaY, deltaMode: e.deltaMode }))
    const unidad = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? hilo.clientHeight : 1 / zoomDe(pastilla)
    fijarScroll(hilo, hilo.scrollTop + e.deltaY * unidad)
  }
  pastilla.addEventListener('pointerdown', tomar, op)
  pastilla.addEventListener('pointermove', mover, op)
  pastilla.addEventListener('pointerup', soltar, op)
  pastilla.addEventListener('lostpointercapture', cancelar, op)
  pastilla.addEventListener('pointercancel', cancelar, op)
  pastilla.addEventListener('click', descartarClic, { ...op, capture: true })
  asa.addEventListener('keydown', teclas, op)
  asa.addEventListener('click', activar, op)
  pastilla.addEventListener('wheel', rueda, { ...op, passive: false })
  return () => {
    eventos.abort()
    dimensiones.disconnect()
    hijos.disconnect()
    observarPalabra.disconnect()
  }
}

// El atributo data-tts-barra identifica la fila que descuenta el seguimiento.
// El portal no ocupa fila ni hereda el recorte o la transformación del panel.
export function PastillaLector({ hilo, izquierda, controles, velocidad, derecha, progreso, aviso }:
  ComponentProps<typeof AudioBarFrame> & { hilo: RefObject<HTMLElement | null> }) {
  const pastilla = useRef<HTMLDivElement>(null)
  const asa = useRef<HTMLButtonElement>(null)
  const cuenta = useId()
  useLayoutEffect(() => {
    if (pastilla.current && asa.current && hilo.current) return instalar(pastilla.current, asa.current, hilo.current)
  }, [hilo])
  if (typeof document === 'undefined') return null

  const ayuda = [tr('Arrastra = mover'), tr('Flechas'), tr('Restablecer') + ' (' + tr('Inicio') + ' / ' + tr('Doble clic') + ')'].join(' · ')
  return createPortal(
    <div ref={pastilla} data-lector-chat data-tts-exclude role="group" aria-label={tr('Lectura')} {...GESTOS_LECTOR}>
      <div data-transporte>
        <button ref={asa} type="button" data-asa-lector title={ayuda} aria-label={tr('Mover {titulo}', { titulo: tr('Lectura') })}
          aria-describedby={cuenta} aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home">
          <GripVertical size={16} aria-hidden />
          <span id={cuenta}><span className="sr-only">{ayuda} · {tr('Párrafo')} </span>{izquierda}{progreso}</span>
        </button>
        {controles}
        {velocidad}
        {derecha}
      </div>
      {aviso}
    </div>, document.body,
  )
}

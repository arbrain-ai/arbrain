// Las medidas de Touch y DOMRect están en coordenadas de la pantalla. Las del
// desplazamiento y de transform se expresan en píxeles locales del lector.
type Punto = { x: number; y: number }
type Marco = { left: number; top: number; width: number; height: number }
type Contacto = Pick<Touch, 'clientX' | 'clientY'>

export function medirPinza(a: Contacto, b: Contacto) {
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    distancia: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY),
  }
}

export function posicionEnPagina(p: Punto, r: Marco): Punto {
  return { x: (p.x - r.left) / r.width, y: (p.y - r.top) / r.height }
}

export function desfase(ancla: Punto, r: Marco, destino: Punto, zoom: number): Punto {
  return {
    x: (r.left + ancla.x * r.width - destino.x) / zoom,
    y: (r.top + ancla.y * r.height - destino.y) / zoom,
  }
}

// Buscar por altura también funciona cuando el centro cae en el margen lateral.
function paginaEn(hojas: HTMLElement, y: number) {
  let a = 0, b = hojas.children.length - 1
  while (a < b) {
    const i = Math.floor((a + b) / 2)
    if (hojas.children[i].getBoundingClientRect().bottom < y) a = i + 1
    else b = i
  }
  return hojas.children.item(a)
}

export function conectarPinzaPdf(caja: HTMLElement, hojas: HTMLElement, escala: number,
  acotar: (n: number) => number, confirmar: (n: number) => void) {
  function iniciar(p: ReturnType<typeof medirPinza>) {
    const pagina = paginaEn(hojas, p.y)
    if (!pagina || p.distancia < 1 || !hojas.offsetWidth) return
    const r = pagina.getBoundingClientRect()
    if (!r.width || !r.height) return
    // Anclar a la página concreta: las separaciones entre hojas no escalan.
    const ancla = posicionEnPagina(p, r)
    const base = hojas.getBoundingClientRect()
    const zoom = base.width / hojas.offsetWidth
    const x = p.x - base.left, y = p.y - base.top
    let destino = p, nueva = escala
    return {
      mover(q: typeof p) {
        destino = q
        nueva = acotar(escala * q.distancia / p.distancia)
        const factor = nueva / escala
        const dx = (q.x - base.left - x * factor) / zoom
        const dy = (q.y - base.top - y * factor) / zoom
        // Una transformación de la vista ya renderizada. PDF.js solo redibuja al soltar.
        hojas.style.transform = `translate3d(${dx}px,${dy}px,0) scale(${factor})`
      },
      terminar() {
        hojas.style.transform = ''
        if (nueva !== escala) confirmar(nueva)
        const delta = desfase(ancla, pagina.getBoundingClientRect(), destino, zoom)
        caja.scrollLeft += delta.x
        caja.scrollTop += delta.y
      },
    }
  }
  let gesto: ReturnType<typeof iniciar>
  function cancelar() {
    gesto = undefined
    hojas.style.transform = ''
  }
  function empezar(e: TouchEvent) {
    if (e.touches.length !== 2) return cancelar()
    gesto = iniciar(medirPinza(e.touches[0], e.touches[1]))
    if (gesto && e.cancelable) e.preventDefault()
  }
  function mover(e: TouchEvent) {
    if (!gesto || e.touches.length !== 2) return
    if (e.cancelable) e.preventDefault()
    gesto.mover(medirPinza(e.touches[0], e.touches[1]))
  }
  function soltar(e: TouchEvent) {
    if (!gesto || e.touches.length >= 2) return
    const fin = gesto
    gesto = undefined
    fin.terminar()
  }
  // WebKit también envía gesture* al controlador general de zoom de Arbrain.
  function evitarDobleZoom(e: Event) { if (gesto && e.cancelable) e.preventDefault() }
  caja.addEventListener('touchstart', empezar, { passive: false })
  caja.addEventListener('touchmove', mover, { passive: false })
  caja.addEventListener('touchend', soltar)
  caja.addEventListener('touchcancel', cancelar)
  caja.addEventListener('gesturestart', evitarDobleZoom, { passive: false })
  caja.addEventListener('gesturechange', evitarDobleZoom, { passive: false })
  return () => {
    cancelar()
    caja.removeEventListener('touchstart', empezar)
    caja.removeEventListener('touchmove', mover)
    caja.removeEventListener('touchend', soltar)
    caja.removeEventListener('touchcancel', cancelar)
    caja.removeEventListener('gesturestart', evitarDobleZoom)
    caja.removeEventListener('gesturechange', evitarDobleZoom)
  }
}

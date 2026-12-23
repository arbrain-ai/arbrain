import { escalaRect, fijarScroll } from './desplazar'

/** El historial cambia de alto mientras la ventana está fuera. Guardamos solo
 * identidad y geometría, nunca el texto ni referencias a nodos desmontados. */
export interface PuntoLectura {
  sesion: string
  mensaje: string
  y: number
  bloque?: number
  yBloque?: number
  /** Borde superior del hilo al medir, en px de layout. Ver `cajaMovida`. */
  tope?: number
}

/**
 * ¿El borde superior del hilo se movió desde que se midió el punto? (21 dic 2026). `y` es la distancia del párrafo a
 * ese borde, y el borde no es fijo: en el teléfono, al abrir el panel aparece la fila de pestañas encima del chat y el
 * hilo baja 44 px, mientras su relleno superior cede lo mismo. Chromium deja el texto quieto en la pantalla (el cambio
 * de relleno suspende su anclaje) y WebKit lo mantiene pegado al borde. Las dos cosas se deshacen solas cuando la caja
 * regresa. Restaurar `y` ahí leía el cambio de caja como 44 px de deriva y movía el scroll en la ida; si el punto
 * caducaba durante la visita, en la vuelta nadie lo deshacía y el párrafo quedaba 44 px más abajo. Puro, para el test.
 */
export function cajaMovida(topeAhora: number, topeGuardado: number | undefined): boolean {
  return topeGuardado != null && Number.isFinite(topeGuardado) && Number.isFinite(topeAhora) && Math.abs(topeAhora - topeGuardado) > 0.5
}

const BLOQUES = ':is([data-lectura-desde],[data-tts-content]) :is(p,h1,h2,h3,h4,h5,h6,li,pre,blockquote,table)'

export function alFinalDelHilo(hilo: HTMLElement) {
  // Los 80 px de cortesía de la flecha no significan que terminaste de leer.
  return hilo.scrollHeight - hilo.clientHeight - hilo.scrollTop <= 2
}

/**
 * ¿Sigue al final quien ya estaba ahí? (21 dic 2026). Un evento `scroll` sin movimiento no dice que alguien se fue. Al
 * abrir una conversación el hilo se ancla al final mientras el markdown y las imágenes siguen montando: el evento de
 * ese mismo anclaje llegaba con el contenido ya crecido, se leía como «ya no está al final» y nadie seguía el
 * crecimiento. Medido en el arnés: tres de cuatro aperturas quedaban a media conversación (1 252 de 2 927 px). Quien
 * estaba al final y no se movió sigue al final, y el observador de tamaño lo alcanza. Quien llama lo aplica solo en
 * reposo: con una respuesta en curso el hilo no persigue el final y `estaba` debe llegar en falso. Puro, para el test.
 */
export function sigueAlFinal(alFondo: boolean, cambio: number, estaba: boolean): boolean {
  return alFondo || (cambio === 0 && estaba)
}

export function puntoDeLectura(hilo: HTMLElement): PuntoLectura | undefined {
  const sesion = hilo.dataset.chatSession
  if (!sesion || !hilo.clientHeight || alFinalDelHilo(hilo)) return
  const vista = hilo.getBoundingClientRect()
  const guia = vista.top + vista.height / 4
  // En la rueda y la inercia, evitar medir todo el historial por fotograma.
  // Las filas se apilan sin solaparse. Los bloques internos sí pueden anidarse.
  const filas = hilo.querySelectorAll<HTMLElement>('[data-msg-id]')
  let inicio = 0, fin = filas.length
  while (inicio < fin) {
    const mitad = Math.floor((inicio + fin) / 2)
    if (filas[mitad].getBoundingClientRect().bottom <= guia) inicio = mitad + 1
    else fin = mitad
  }
  for (let n = inicio; n < filas.length; n++) {
    const fila = filas[n]
    const caja = fila.getBoundingClientRect()
    if (caja.bottom <= guia || !fila.dataset.msgId) continue
    if (caja.top >= vista.bottom) break
    const k = escalaRect(hilo)
    const punto: PuntoLectura = { sesion, mensaje: fila.dataset.msgId, y: (caja.top - vista.top) / k, tope: vista.top / k }
    const partes = fila.querySelectorAll<HTMLElement>(BLOQUES)
    for (let i = 0; i < partes.length; i++) {
      const rect = partes[i].getBoundingClientRect()
      if (rect.bottom <= guia) continue
      if (rect.top < vista.bottom) {
        punto.bloque = i
        punto.yBloque = (rect.top - vista.top) / k
      }
      break
    }
    return punto
  }
}

/** Se mide el error restante, no la diferencia de alturas. Chromium puede
 * haberlo compensado ya y lo que crezca por debajo no debe mover la lectura.
 * Si lo que cambió fue la caja del hilo (`cajaMovida`), el punto se vuelve a
 * medir donde el navegador dejó el párrafo y el scroll no se toca: la ida y la
 * vuelta quedan simétricas con el punto vivo, caducado o sin él. `restaurando`
 * (una conversación recién montada desde la memoria) sí lleva el párrafo a su
 * sitio: ahí no hay una caja anterior a la que volver. */
export function volverAlPunto(hilo: HTMLElement, punto: PuntoLectura, restaurando = false): boolean {
  if (hilo.dataset.chatSession !== punto.sesion || !hilo.clientHeight) return false
  const fila = hilo.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(punto.mensaje)}"]`)
  if (!fila) return false
  const bloque = punto.bloque != null ? fila.querySelectorAll<HTMLElement>(BLOQUES)[punto.bloque] : undefined
  const vista = hilo.getBoundingClientRect()
  const k = escalaRect(hilo)
  const tope = vista.top / k
  const actual = ((bloque ?? fila).getBoundingClientRect().top - vista.top) / k
  if (!restaurando && cajaMovida(tope, punto.tope)) {
    punto.tope = tope
    punto.y = (fila.getBoundingClientRect().top - vista.top) / k
    if (bloque && punto.yBloque != null) punto.yBloque = actual
    return true
  }
  const y = bloque && punto.yBloque != null ? punto.yBloque : punto.y
  if (Math.abs(actual - y) > 0.75) fijarScroll(hilo, hilo.scrollTop + actual - y)
  if (punto.tope != null) punto.tope = tope
  return true
}

/** Aviso en el hilo: lo de arriba cambió de alto y el renglón ya se devolvió a su sitio. Las medidas guardadas caducan. */
export const HILO_ACOMODADO = 'arbrain:hilo-acomodado'

/**
 * El renglón que se está viendo y su lugar en la PANTALLA (no en el hilo, cuyo borde superior también se mueve cuando una
 * barra entra o sale). Al principio del hilo no se corrige: ahí el contenido baja completo y nada queda tapado.
 * `regresar` dice si el borde de arriba se movió: si no, no hay nada que acomodar ni que avisar.
 */
export function renglonALaVista(): { hilo: HTMLElement; regresar: () => boolean } | null {
  const hilo = document.querySelector<HTMLElement>('[data-arbrain-scroll="chat"]')
  if (!hilo?.clientHeight) return null
  const vista = hilo.getBoundingClientRect()
  const guia = vista.top + vista.height / 4
  const debajo = (el: Element) => el.getBoundingClientRect().bottom > guia
  const fila = Array.from(hilo.querySelectorAll<HTMLElement>('[data-msg-id]')).find(debajo)
  const renglon = fila && (Array.from(fila.querySelectorAll<HTMLElement>(BLOQUES)).find(debajo) ?? fila)
  const y = renglon?.getBoundingClientRect().top ?? 0
  const alPrincipio = hilo.scrollTop <= 2
  return {
    hilo,
    regresar() {
      if (Math.abs(hilo.getBoundingClientRect().top - vista.top) < 0.5) return false
      if (alPrincipio || !renglon?.isConnected) return true
      const corrimiento = (renglon.getBoundingClientRect().top - y) / escalaRect(hilo)
      if (Math.abs(corrimiento) > 0.5) fijarScroll(hilo, hilo.scrollTop + corrimiento)
      return true
    },
  }
}

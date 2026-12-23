/**
 * Controles flotantes del chat en el teléfono (20 dic 2026, Daniel: «una interfaz inteligente sabe cuándo desaparecer»).
 * La franja superior ya no reserva altura: el cajón y el panel flotan en las esquinas y ceden el espacio cuando se lee
 * hacia abajo o se escribe. Vuelven como en un navegador: al subir un poco, al llegar a un extremo del hilo o al soltar
 * la caja. Aquí vive solo la decisión (sin DOM) para poder probarla; el cableado está en `useControlesFlotantes`.
 */
/** `total` = alto del contenido la última vez que se miró (para reconocer el anclaje del navegador, ver `alDesplazar`). */
export interface EstadoControles { visibles: boolean; top: number; acumulado: number; alto?: number; total?: number }
/**
 * `alto` = alto visible del hilo: si cambia, el desplazamiento vino del acomodo (teclado, aviso, caja), no del dedo.
 * `programa` (21 dic 2026) = este desplazamiento lo escribió la propia app (`fijarScroll`): el lector que sigue la voz,
 * la corrección del punto de lectura cuando crece un mensaje de arriba, el anclaje al final. Eso no es leer con el
 * dedo y no cede los controles. Medido: tras subir 900 px a leer, una corrección de +32 px los escondía y «Abrir el
 * panel» quedaba sin toque hasta que el dedo volvía a subir.
 * `total` = alto del contenido (`scrollHeight`). Si el hilo bajó lo mismo que creció, no leyó nadie: un mensaje de
 * arriba cambió de alto y el navegador sostuvo el párrafo en su sitio (anclaje de scroll). Tampoco cede los controles.
 * Medido en WebKit al 120 %: al subir a leer, un mensaje se materializa 35 px más alto, el navegador baja el hilo 34 px
 * y los controles se escondían.
 * `fijos` = hay una barra de audio debajo: la fila es una cabecera de verdad y esconderla solo dejaría un hueco.
 */
export interface LecturaScroll { top: number; max: number; escribiendo: boolean; alto?: number; programa?: boolean; total?: number; fijos?: boolean }

/** Recorrido acumulado en un mismo sentido antes de esconder o mostrar: un roce o el rebote de iOS no los mueve. */
export const UMBRAL_PX = 28
/** Tan cerca de un extremo se consideran «en reposo» y se ven. */
export const EXTREMO_PX = 24

/** Más que esto en un solo evento no lo hace un dedo. */
export const SALTO_PX = 400

export const INICIAL: EstadoControles = { visibles: true, top: 0, acumulado: 0 }

/** Margen entre lo que creció el contenido y lo que bajó el hilo para llamarlo anclaje (redondeos con zoom). */
export const ANCLAJE_PX = 2

export function alDesplazar(e: EstadoControles, l: LecturaScroll): EstadoControles {
  const crecio = l.total != null && e.total != null ? l.total - e.total : 0
  const bajo = Math.max(0, Math.min(l.top, Math.max(0, l.max))) - e.top
  // El contenido creció por arriba y el hilo bajó lo mismo: nadie leyó. Se trata como un desplazamiento de la app.
  const anclaje = crecio > 0 && bajo > 0 && Math.abs(crecio - bajo) <= ANCLAJE_PX
  const s = decidir(e, anclaje ? { ...l, programa: true } : l)
  return l.total == null ? s : { ...s, total: l.total }
}

function decidir(e: EstadoControles, l: LecturaScroll): EstadoControles {
  const top = Math.max(0, Math.min(l.top, Math.max(0, l.max)))
  const delta = top - e.top
  const alto = l.alto
  if (l.fijos) return { visibles: !l.escribiendo, top, acumulado: 0, alto }
  if (alto != null && e.alto != null && alto !== e.alto) return { visibles: e.visibles, top, acumulado: 0, alto }
  // Un salto de casi una pantalla en un solo evento es el programa (restaurar la posición al volver del panel, «ir al
  // final», cargar la conversación), no un dedo: no cuenta como lectura.
  if (Math.abs(delta) > Math.max(SALTO_PX, (alto ?? 0) * .75)) return { visibles: e.visibles || l.max - top <= EXTREMO_PX || top <= EXTREMO_PX, top, acumulado: 0, alto }
  // Hilo que no desplaza, o el principio: nada que ceder.
  if (l.max <= EXTREMO_PX || top <= EXTREMO_PX) return { visibles: !l.escribiendo, top, acumulado: 0, alto }
  // Lo que baja la app no cuenta como lectura ni se suma al recorrido del dedo. Puede mostrarlos (llegó al final).
  if (delta > 0 && l.programa) {
    return { visibles: e.visibles || (!l.escribiendo && l.max - top <= EXTREMO_PX), top, acumulado: Math.min(0, e.acumulado), alto }
  }
  // Mismo sentido suma; al cambiar de sentido la cuenta vuelve a empezar.
  const acumulado = delta === 0 ? e.acumulado : Math.sign(delta) === Math.sign(e.acumulado) ? e.acumulado + delta : delta
  if (acumulado <= -UMBRAL_PX) return { visibles: true, top, acumulado: 0, alto }
  // Al final del hilo (reposo normal, también mientras la respuesta llega y el hilo sigue pegado abajo) se ven. Al
  // escribir no: la caja crece y recoloca el hilo, y eso no es una petición de controles.
  if (!l.escribiendo && l.max - top <= EXTREMO_PX) return { visibles: true, top, acumulado: 0, alto }
  if (acumulado >= UMBRAL_PX) return { visibles: false, top, acumulado: 0, alto }
  return { visibles: e.visibles, top, acumulado, alto }
}

/** La caja toma o suelta el foco con teclado en pantalla: al escribir ceden; al soltar vuelven. */
export function alEscribir(e: EstadoControles, escribiendo: boolean): EstadoControles {
  return { ...e, visibles: !escribiendo, acumulado: 0 }
}

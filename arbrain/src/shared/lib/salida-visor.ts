/**
 * Salida de los visores de pantalla completa (30 nov 2026). El dueño abrió en el iPhone una presentación HTML que Levy le
 * compartió en el chat y no pudo regresar ni salir: la app instalada navegó a la página del archivo, sin barra del
 * navegador, sin botón de cerrar, y le tocó matar la app. Regla desde entonces: todo visor de pantalla completa tiene
 * tres salidas que el contenido no puede tapar:
 *   1. un botón «Volver» arriba, fuera del contenido y respetando el safe-area;
 *   2. un gesto: deslizar desde el borde izquierdo o arrastrar la barra hacia abajo;
 *   3. el «atrás» del sistema (Android, PWA, navegador): cada visor abierto deja una entrada en el historial, y volver
 *      cierra el visor de arriba en vez de dejar la app atrapada o salir de ella.
 *
 * Aquí viven la decisión del gesto y la pila del historial, puras y con el historial inyectado para probarlas sin DOM.
 * El hook (`useSalidaVisor`) y el visor (`VisorConSalida`) las conectan a React.
 */

/** Ancho del borde izquierdo desde el que un deslizamiento cuenta como «volver» (px). */
export const BORDE_GESTO = 24
/** Recorrido que cierra sin importar la velocidad (px). */
export const DISTANCIA_CIERRE = 80
/** Un tirón rápido cierra con menos recorrido: px/ms y recorrido mínimo. */
export const VELOCIDAD_CIERRE = 0.6
export const DISTANCIA_TIRON = 32

export type OrigenGesto = 'borde' | 'barra'
export interface Arrastre { x0: number; y0: number; x: number; y: number; ms: number }

/**
 * ¿El arrastre cierra el visor? Desde el borde izquierdo cuenta el avance a la derecha; desde la barra, hacia abajo.
 * El eje principal debe dominar al otro (un scroll vertical que empezó en el borde no cierra).
 */
export function gestoCierra(a: Arrastre, origen: OrigenGesto): boolean {
  const dx = a.x - a.x0
  const dy = a.y - a.y0
  const [avance, lateral] = origen === 'borde' ? [dx, Math.abs(dy)] : [dy, Math.abs(dx)]
  if (origen === 'borde' && a.x0 > BORDE_GESTO) return false
  if (avance <= 0 || avance < lateral * 1.2) return false
  if (avance >= DISTANCIA_CIERRE) return true
  return avance >= DISTANCIA_TIRON && a.ms > 0 && avance / a.ms >= VELOCIDAD_CIERRE
}

/** Cuánto se mueve el visor mientras se arrastra (retroalimentación): solo hacia el lado que cierra, nunca al revés. */
export function desplazamientoArrastre(a: Arrastre, origen: OrigenGesto): number {
  if (origen === 'borde' && a.x0 > BORDE_GESTO) return 0
  return Math.max(0, origen === 'borde' ? a.x - a.x0 : a.y - a.y0)
}

/** Lo mínimo del `window.history` que usa la pila (inyectable en pruebas). */
export interface Historial {
  readonly state: unknown
  pushState(estado: unknown, titulo: string): void
  back(): void
}

const LLAVE = 'arbrainVisor'

function idDelEstado(estado: unknown): number {
  const v = estado && typeof estado === 'object' ? (estado as Record<string, unknown>)[LLAVE] : undefined
  return typeof v === 'number' ? v : 0
}

export interface PilaVisores {
  /** Registra un visor recién abierto: empuja su entrada al historial (misma URL) y devuelve su id. */
  abrir(cerrar: () => void): number
  /** El visor se cerró por su cuenta (botón, gesto, Esc, desmontaje): si su entrada está arriba, se retira con back(). */
  soltar(id: number): void
  /** `popstate`: cierra, de arriba hacia abajo, cada visor cuya entrada ya quedó por delante de la actual. */
  alRetroceder(): void
  /** Ids abiertos, de abajo hacia arriba. */
  abiertos(): number[]
}

/**
 * Pila de visores sobre el historial. Los ids crecen, así que «volver» a la entrada N cierra todos los visores con id
 * mayor que N, aunque alguno se haya cerrado fuera de orden. El estado de Next (`__NA`, árbol) se copia en cada entrada
 * nueva para que su router reconozca la entrada al volver y no recargue la página.
 */
export function crearPilaVisores(h: Historial): PilaVisores {
  let siguiente = 1
  const pila: Array<{ id: number; cerrar: () => void }> = []
  // back() propios en vuelo: su popstate no es un «atrás» de la persona y no debe cerrar otro visor (en desarrollo,
  // StrictMode monta, desmonta y vuelve a montar: sin esto el segundo montaje se cerraba solo).
  let propios = 0
  return {
    abrir(cerrar) {
      const id = siguiente++
      pila.push({ id, cerrar })
      const base = h.state && typeof h.state === 'object' ? (h.state as Record<string, unknown>) : {}
      h.pushState({ ...base, [LLAVE]: id }, '')
      return id
    },
    soltar(id) {
      const i = pila.findIndex((v) => v.id === id)
      if (i < 0) return
      pila.splice(i, 1)
      if (idDelEstado(h.state) === id) { propios++; h.back() }
    },
    alRetroceder() {
      if (propios > 0) { propios--; return }
      const actual = idDelEstado(h.state)
      for (let i = pila.length - 1; i >= 0; i--) {
        const v = pila[i]
        if (v.id <= actual) continue
        pila.splice(i, 1)
        v.cerrar()
      }
    },
    abiertos: () => pila.map((v) => v.id),
  }
}

let global: PilaVisores | null = null

/** La pila de la ventana, con su escucha de `popstate` puesta una sola vez. */
export function pilaVisores(): PilaVisores | null {
  if (typeof window === 'undefined') return null
  if (!global) {
    const pila = crearPilaVisores(window.history)
    window.addEventListener('popstate', () => pila.alRetroceder())
    global = pila
  }
  return global
}

/**
 * ¿Un archivo del chat se abre dentro de la app (visor con salida) en vez de en otra pestaña? Sí en la app instalada
 * (ahí «otra pestaña» es la misma ventana, sin barra ni atrás: el bug del 30 nov) y en un teléfono. No en la app de
 * escritorio (va al navegador del sistema) ni en un navegador de computadora, donde la pestaña nueva ya tiene su salida.
 */
export function abrirDentro({ escritorio, instalada, telefono }: { escritorio: boolean; instalada: boolean; telefono: boolean }): boolean {
  if (escritorio) return false
  return instalada || telefono
}

/** Lectura puntual del navegador para `abrirDentro`. */
export function esAppInstalada(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true
}

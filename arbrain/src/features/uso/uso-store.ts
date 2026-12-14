import { create } from 'zustand'

/**
 * Abierto o cerrado de la vista «Uso» (24 nov 2026). La abren el botón del pie de la barra y ⌘U. El ancla es el botón
 * visible (escritorio o cajón del teléfono); sin botón a la vista (barra escondida), la vista se pinta sin ancla.
 */
interface UsoStore {
  abierto: boolean
  abrir: () => void
  cerrar: () => void
  alternar: () => void
}

export const useUso = create<UsoStore>((set, get) => ({
  abierto: false,
  abrir: () => set({ abierto: true }),
  cerrar: () => set({ abierto: false }),
  alternar: () => set({ abierto: !get().abierto }),
}))

/** El botón «Uso» montado ahora (hay uno solo: la columna del escritorio o la del cajón). */
export const anclaUso: { current: HTMLElement | null } = { current: null }

// El gesto se completa al soltar la segunda tecla. Nunca interceptar Option + letra.
export const usaDobleOption = typeof navigator !== 'undefined' &&
  /^Mac/.test(navigator.platform) && !(navigator.maxTouchPoints > 1)

type Tecla = Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing' | 'timeStamp'>
export function dobleOption(alCompletar: () => void) {
  let pulsada = ''
  let inicio = 0
  let anterior = -Infinity
  const limpiar = () => { pulsada = ''; anterior = -Infinity }
  function tecla(e: Tecla, baja: boolean) {
    if ((e.code !== 'AltLeft' && e.code !== 'AltRight') ||
        e.repeat || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return limpiar()
    if (baja) {
      if (pulsada) return limpiar()
      pulsada = e.code
      inicio = e.timeStamp
      return
    }
    if (pulsada !== e.code || e.timeStamp - inicio > 300) return limpiar()
    pulsada = ''
    if (e.timeStamp - anterior <= 400) {
      limpiar()
      alCompletar()
    } else anterior = e.timeStamp
  }
  return { bajar: (e: Tecla) => tecla(e, true), subir: (e: Tecla) => tecla(e, false), limpiar }
}

import { Component } from 'react'
import { chatSpeech } from '../lib/chat-speech'
import { HILO_ACOMODADO, renglonALaVista } from '../lib/punto-lectura'

/**
 * Lo fijo de arriba (la barra de audio, la fila de controles del teléfono) empuja el hilo al aparecer y al irse. Cuando
 * cambia `clave`, el renglón que se está viendo queda en el mismo lugar de la pantalla. Se mide justo antes de que React
 * toque el DOM y se corrige antes de pintar: por eso es una clase (un efecto llegaría con el hilo ya movido).
 */
export class ConservaRenglon extends Component<{ clave: string }> {
  getSnapshotBeforeUpdate(previo: { clave: string }) {
    return previo.clave === this.props.clave ? null : renglonALaVista()
  }
  componentDidUpdate(_props: unknown, _estado: unknown, renglon: ReturnType<typeof renglonALaVista>) {
    if (!renglon?.regresar()) return
    renglon.hilo.dispatchEvent(new Event(HILO_ACOMODADO))
    chatSpeech?.reacomodar()
  }
  render() { return null }
}

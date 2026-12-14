// Ventana aparte de la prueba (/panel?ventana=N): su propia tira, con la lógica REAL.
import './wkwebview'
import { vidaDeVentana } from '../../../src/features/cabina/panel/ventanas'
import { soyVentana, usePanelFijadas } from '../../../src/features/cabina/panel/fijadas'
import { ventanaDeParametro } from '../../../src/features/cabina/panel/pestanas-fuera'
import { montar } from './maqueta'

const w = window as unknown as Record<string, unknown>
// Congelación de Chrome a una ventana oculta (6 dic 2026), simulada en el canal: congelada no manda nada (sus latidos no corren) y lo
// que le llega espera en la fila; al despertar lo procesa en orden. Pausar el depurador no sirve: la emergente comparte hilo con la
// principal y la congelaba también.
let congelada = false
const fila: (() => void)[] = []
const Nativo = window.BroadcastChannel
window.BroadcastChannel = class extends Nativo {
  set onmessage(f: ((this: BroadcastChannel, e: MessageEvent) => unknown) | null) {
    super.onmessage = f && (e => { if (congelada) fila.push(() => f.call(this, e)); else f.call(this, e) })
  }
  get onmessage() { return super.onmessage }
  postMessage(m: unknown) { if (!congelada) super.postMessage(m) }
}
w.__congelar = () => { congelada = true }
w.__descongelar = () => { congelada = false; fila.splice(0).forEach(f => f()) }
const id = ventanaDeParametro(new URLSearchParams(location.search).get('ventana'))!
soyVentana(id)
usePanelFijadas.getState().cargar()
montar(id, document.querySelector<HTMLElement>('[data-panel-derecho]')!)
vidaDeVentana(id)
w.__store = usePanelFijadas
w.__listo = true

// Componentes de producción en perfiles desechables. La prueba solo simula el entorno del shell.
import { createRoot } from 'react-dom/client'
import { Contenido } from '@/features/cabina/panel/PanelDerecho'
import { FilaPestanas } from '@/features/cabina/panel/FilaPestanas'
import { PantallaCompleta, useAtajoPantallaCompleta } from '@/features/cabina/panel/PantallaCompleta'
import { BotonPanel } from '@/features/cabina/panel/BotonPanel'
import { usePanelFijadas, soyVentana, type Fijada } from '@/features/cabina/panel/fijadas'
import { useDivisiones } from '@/features/cabina/panel/division-store'
import { useLayoutStore } from '@/shared/stores/layout-store'
import { useAtajosCtrl } from '@/shared/hooks/useAtajosCtrl'
import { ZoomController, claveZoomVentana } from '@/shared/components/ZoomController'
import s from '@/features/cabina/panel/panel.module.css'
import '@/features/chat/components/espacio-chat.css'

const q = new URLSearchParams(location.search)
const propia = q.has('ventana') ? 'ventana-1' : 'principal'
const aparte = propia !== 'principal'
const movil = q.has('movil')
const ancho = Number(q.get('ancho'))
const fijadas: Fijada[] = [{ id: 'cal', input: { vista: 'calendario' }, en: 1 }]
if (q.has('docs')) {
  fijadas.push(
    { id: 'norte', input: { vista: 'documento', ruta: 'norte/Plan.pdf' }, en: 2 },
    { id: 'sur', input: { vista: 'documento', ruta: 'sur/Plan.pdf' }, en: 3 },
    { id: 'guia', input: { vista: 'documento', ruta: 'Guía de observación de las aves migratorias de la laguna.pdf' }, en: 4 },
  )
}
if (q.has('vacio')) fijadas.length = 0
const orden = fijadas.map(f => f.id)
localStorage.removeItem('arbrain.division.' + propia)
soyVentana(propia)
usePanelFijadas.getState().cargar()
usePanelFijadas.setState({ fijadas, orden, taller: !q.has('vacio'), activa: 'taller',
  enVentana: aparte ? Object.fromEntries([...orden, 'taller'].map(id => [id, propia])) : {},
  ancladas: q.has('fija') ? ['cal'] : [] })
if (q.has('division')) useDivisiones.getState().poner(propia, {
  celdas: ['cal', 'taller', null, null], grupos: { taller: 1 }, foco: 1,
})
useLayoutStore.setState({ panelDerechoOpen: true, barraFundida: !movil, levyFlotante: false })
const clave = aparte ? claveZoomVentana(propia) : 'mc-ui-zoom'
localStorage.setItem(clave, q.get('zoom') ?? '1')
if (!movil) document.documentElement.dataset.barraFundida = '1'

function App() {
  useAtajoPantallaCompleta(!aparte && !movil)
  useAtajosCtrl({ soloCerrar: aparte })
  const enfoque = useLayoutStore(st => st.enfoquePanel)
  const abierto = useLayoutStore(st => st.panelDerechoOpen)
  if (movil) return <FilaPestanas />
  return <div data-columnas-app style={{ display: 'flex', height: 'var(--ui-zoomed-app-h,100vh)' }}>
    <ZoomController clave={clave} rueda={aparte} />
    {!aparte && <main data-shell-main style={{ flex: 1 }}><div data-accion-panel><BotonPanel /></div></main>}
    {abierto && <aside data-panel-derecho className={aparte ? s.ventana : s.lateral} style={{ width: aparte ? '100%' : ancho }}>
      <Contenido modo={aparte ? 'ventana' : 'lateral'} ventana={propia} onCerrar={() => {}} />
    </aside>}
    {enfoque && <PantallaCompleta />}
  </div>
}
createRoot(document.getElementById('raiz')!).render(<App />)

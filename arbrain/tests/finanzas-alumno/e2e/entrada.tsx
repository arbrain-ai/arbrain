// Arnés de Finanzas del alumno (26 nov 2026): la vista REAL (FinanzasAlumno, con su lectura y su subida) contra la API
// simulada por capturas.mjs con un alumno de EJEMPLO. Sin login ni Next.
//   ?donde=panel|hilo|seccion  ?tema=claro|oscuro  ?ancho=560
import { createRoot } from 'react-dom/client'
import { FinanzasAlumno } from '@/features/finanzas-alumno/FinanzasAlumno'

const q = new URLSearchParams(location.search)
const donde = q.get('donde') ?? 'panel'
document.documentElement.classList.toggle('dark', q.get('tema') === 'oscuro')
const ancho = Number(q.get('ancho')) || (donde === 'hilo' ? 640 : donde === 'seccion' ? 980 : 560)
createRoot(document.getElementById('raiz')!).render(
  <div data-captura style={{ width: ancho, padding: donde === 'seccion' ? '28px 32px' : 14, boxSizing: 'border-box', margin: '0 auto', background: 'var(--background)' }}>
    <FinanzasAlumno grande={donde !== 'hilo'} />
  </div>,
)

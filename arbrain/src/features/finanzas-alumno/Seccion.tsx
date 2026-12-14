'use client'
/** /finanzas en la edición del alumno (26 nov 2026): la misma vista de la pestaña del panel, a lo ancho. */
import { FinanzasAlumno } from './FinanzasAlumno'
import e from '@/features/cabina/vistas/equipo.module.css'

export function FinanzasAlumnoSeccion() {
  return <main className={e.pagina}>
    <div className={e.paginaScroll}>
      <FinanzasAlumno grande />
    </div>
  </main>
}

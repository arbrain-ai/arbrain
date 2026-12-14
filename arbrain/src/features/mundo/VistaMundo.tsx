'use client'
/**
 * Mundo como vista (2 dic 2026): la pestaña `mundo` del panel, la tarjeta del hilo (`mostrar {vista:"mundo"}`) y la sección
 * /mundo montan el MISMO globo. Este archivo es ligero a propósito: el globo y MapLibre (WebGL) solo se descargan cuando
 * alguien abre el mundo; el resto de la app no pesa más.
 */
import dynamic from 'next/dynamic'
import type { InicioMundo } from './Globo'
import s from './mundo.module.css'
import { tr } from '@/shared/i18n'

export function Carga() {
  return <div className={s.mundo} data-cargando aria-label={tr('Encendiendo el globo')} role="status" />
}

const GloboPerezoso = dynamic(() => import('./Globo').then(m => m.Globo), { ssr: false, loading: () => <Carga /> })

/** En el panel (a lo alto de la pestaña) o en el hilo (una tarjeta de alto fijo). */
export function VistaMundo({ grande, llena }: { grande?: boolean; llena?: boolean }) {
  return <GloboPerezoso donde="panel" alto={llena ? undefined : grande ? 560 : 380} />
}

/** La sección /mundo: el globo a todo lo que da la pantalla. `inicio` viene de la URL (lon, lat, z, anio, modo). */
export function MundoSeccion({ inicio }: { inicio?: InicioMundo }) {
  return <main style={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
    <GloboPerezoso donde="seccion" inicio={inicio} />
  </main>
}

export const resumenMundo = () => 'Mundo · el planeta real, su relieve y sus fronteras en el tiempo'

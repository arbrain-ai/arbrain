'use client'
import { useEffect, useState } from 'react'
import { Estrategia } from '@/features/negocio/SeccionEstrategia'
import { PanelDecada } from '@/features/negocio/PanelDecada'
import { EVENTO_VISTA_ESTRATEGIA, URL_ESTRATEGIA, type RespuestaEstrategia } from '@/features/negocio/estrategia'
import { esEdicionCliente } from '@/lib/edicion'
import { useFuente } from '../datos'
import d from '@/features/negocio/decada.module.css'

type Ruta = { comparar: boolean; decada: boolean }

// La ruta conserva enlaces compartibles. En la cabina cambia solo el panel, sin
// navegar fuera de la pestaña ni modificar la URL de la sección que lo contiene.
export function VistaEstrategia({ grande, ruta }: { grande?: boolean; ruta?: Ruta }) {
  const [local, elegir] = useState(false)
  const { data } = useFuente<RespuestaEstrategia>(ruta ? null : URL_ESTRATEGIA)
  const comparar = !esEdicionCliente() && (ruta ? ruta.comparar : data?.activo && !data.cliente)
  const decada = comparar && (ruta ? ruta.decada : local)
  useEffect(() => {
    if (ruta) return
    const mercado = () => elegir(false)
    window.addEventListener(EVENTO_VISTA_ESTRATEGIA, mercado)
    return () => window.removeEventListener(EVENTO_VISTA_ESTRATEGIA, mercado)
  }, [ruta])
  return <>
    {comparar && <nav className={d.selector} aria-label="Vistas de estrategia">
      {ruta ? <>
        <a href="/estrategia" aria-current={!decada ? 'page' : undefined}>Mercado</a>
        <a href="/estrategia?vista=decada" aria-current={decada ? 'page' : undefined}>Década</a>
      </> : <>
        <button type="button" aria-pressed={!decada} onClick={() => elegir(false)}>Mercado</button>
        <button type="button" aria-pressed={!!decada} onClick={() => elegir(true)}>Década</button>
      </>}
    </nav>}
    {decada ? <PanelDecada /> : <Estrategia grande={grande} />}
  </>
}

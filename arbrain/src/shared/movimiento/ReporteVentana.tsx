'use client'
import { useEffect } from 'react'
import { alCambiarEstado, estadoVentana, type EstadoVentana } from '@/shared/lib/reposo'

/** Con foco, la ventana late cada tanto: el daemon da por perdida una ventana activa que lleva 60 s sin reportar. */
const LATIDO_MS = 20_000
const CLAVE = 'arbrain.ventana'

function idDeVentana(): string {
  try {
    const previo = sessionStorage.getItem(CLAVE)
    if (previo) return previo
    const nuevo = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `v-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    sessionStorage.setItem(CLAVE, nuevo)
    return nuevo
  } catch { return `v-${Date.now()}` }
}

/**
 * Le dice al daemon si esta ventana está al frente y con foco (24 nov 2026). Con eso decide el aviso del sistema
 * cuando Levy termina, falla o te pregunta: solo sale si ninguna ventana de Arbrain tiene foco
 * (server/src/chat-runtime/aviso-turno.ts). No pinta nada; un fallo de red no importa (el siguiente latido lo repone).
 */
export function ReporteVentana() {
  useEffect(() => {
    const cliente = idDeVentana()
    let ultimo: EstadoVentana | null = null
    const enviar = (estado: EstadoVentana) => {
      ultimo = estado
      void fetch('/api/cabina/ventana', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cliente, estado }), keepalive: true,
      }).catch(() => {})
    }
    enviar(estadoVentana())
    const baja = alCambiarEstado(enviar)
    const latido = setInterval(() => { const e = estadoVentana(); if (e === 'activa' || e !== ultimo) enviar(e) }, LATIDO_MS)
    const alSalir = () => enviar('oculta')
    window.addEventListener('pagehide', alSalir)
    return () => { baja(); clearInterval(latido); window.removeEventListener('pagehide', alSalir) }
  }, [])
  return null
}

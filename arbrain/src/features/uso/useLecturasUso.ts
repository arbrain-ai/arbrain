'use client'
import { useEffect, useState } from 'react'
import { CHAT_ACCOUNTS } from '@/features/chat/stores/account-store'
import { urlTrabajos } from '@/features/cabina/trabajos-modelo'
import { esEdicionCliente } from '@/lib/edicion'
import { catalogoDeUso, leerCuenta, type CatalogoUso } from './lecturas'
import { cuentasParaUso, tokensDeSubagentes, vigente, type CuentaUso, type LecturaUso } from './vista-uso'

// La edición cliente no hereda las cuentas alternas de la instalación original.
const CLIENTE = esEdicionCliente()
export const cuentasUso = cuentasParaUso(CLIENTE, CHAT_ACCOUNTS)

async function opcional(url: string, signal: AbortSignal) {
  try {
    const r = await fetch(url, { signal, cache: 'no-store' })
    return r.ok ? await r.json() : null
  } catch { return null }
}

/** Vive solo mientras el diálogo de ese dueño está abierto. Las cuentas resuelven por separado. */
export function useLecturasUso() {
  const [lecturas, setLecturas] = useState<Partial<Record<CuentaUso, LecturaUso>>>({})
  const [catalogo, setCatalogo] = useState<CatalogoUso | null>(null)
  const [taller, setTaller] = useState<{ en: string; dato: ReturnType<typeof tokensDeSubagentes> } | null>(null)
  const [, repintar] = useState(0)

  useEffect(() => {
    let ciclo: AbortController | undefined
    const consultar = () => {
      if (document.hidden) return
      ciclo?.abort()
      ciclo = new AbortController()
      const { signal } = ciclo
      const plazo = AbortSignal.any([signal, AbortSignal.timeout(32_000)])
      let extras = false
      if (CLIENTE) {
        // La mayoría no usa los tres: ChatGPT y Antigravity solo aparecen si su proveedor está conectado.
        void opcional('/api/chat/proveedores', plazo).then(async d => {
          if (signal.aborted) return
          const c = catalogoDeUso(d)
          setCatalogo(c)
          const codex = c?.identidades.codex ? await leerCuenta('codex', plazo) : { ausente: true as const }
          if (!signal.aborted) setLecturas(prev => ({ ...prev, codex }))
        })
      }
      for (const { id } of cuentasUso) {
        if (CLIENTE && id !== 'default') continue
        void leerCuenta(id, plazo).then(l => {
          if (signal.aborted) return
          setLecturas(prev => ({ ...prev, [id]: l }))
          // El catálogo y el Taller son complementarios. Solo tras confirmar acceso en /limits.
          if (extras || !l || !('limits' in l) || CLIENTE) return
          extras = true
          void opcional('/api/chat/proveedores', plazo).then(d => {
            if (!signal.aborted) setCatalogo(catalogoDeUso(d))
          })
          void opcional(urlTrabajos(1), plazo).then(d => {
            if (!signal.aborted) setTaller({ en: new Date().toISOString(), dato: tokensDeSubagentes(d?.topes) })
          })
        })
      }
    }
    consultar()
    const refresco = setInterval(consultar, 61_000)
    const reloj = setInterval(() => repintar(n => n + 1), 1000)
    const volver = () => {
      if (!document.hidden) { repintar(n => n + 1); consultar() }
    }
    document.addEventListener('visibilitychange', volver)
    return () => {
      ciclo?.abort()
      clearInterval(refresco)
      clearInterval(reloj)
      document.removeEventListener('visibilitychange', volver)
    }
  }, [])

  const ahora = new Date()
  const autorizado = Object.values(lecturas).some(l => l && 'limits' in l)
  return {
    ahora, lecturas, autorizado,
    catalogo: autorizado && catalogo && vigente(catalogo.consultadoEn, ahora) ? catalogo : null,
    sub: autorizado && taller && vigente(taller.en, ahora) ? taller.dato : null,
  }
}

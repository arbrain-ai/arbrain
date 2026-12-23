'use client'
import { useEffect, useMemo, useState } from 'react'
import { fusionarCatalogo, normalizarRemoto, type ComandoCatalogo } from '../lib/command-catalog'
import { useCommandStore } from '../stores/command-store'

// v2 (15 dic 2026): invalida las cachés v1, que podían esconder un modo nuevo (`/compact` en Codex) hasta que el
// daemon respondiera. Subir la versión al cambiar la forma o la poda del catálogo.
const CLAVE = (account: string) => `chat:commands:v2:${account}`
const SIN_NOMBRES: string[] = []

// Una consulta por cuenta por sesión de la app: las paletas montadas después reusan el resultado.
const remotoPorCuenta = new Map<string, ComandoCatalogo[]>()
const enVuelo = new Map<string, Promise<ComandoCatalogo[] | null>>()

function leerCache(account: string): ComandoCatalogo[] {
  try {
    const raw = window.localStorage.getItem(CLAVE(account))
    return raw ? normalizarRemoto(JSON.parse(raw)) : []
  } catch { return [] }
}

function pedir(account: string): Promise<ComandoCatalogo[] | null> {
  const previa = enVuelo.get(account)
  if (previa) return previa
  const p = fetch(`/api/chat/commands?account=${encodeURIComponent(account)}`)
    .then(async (r) => {
      if (!r.ok) return null
      const data = (await r.json()) as { commands?: unknown }
      const lista = normalizarRemoto(data.commands)
      if (!lista.length) return null
      remotoPorCuenta.set(account, lista)
      try { window.localStorage.setItem(CLAVE(account), JSON.stringify(lista)) } catch { /* sin almacenamiento */ }
      return lista
    })
    .catch(() => null)
    .finally(() => { enVuelo.delete(account) })
  enVuelo.set(account, p)
  return p
}

/** Catálogo completo de la paleta «/»: base local al instante, caché de localStorage y luego el daemon. */
export function useCommandCatalog(account: string): ComandoCatalogo[] {
  const [remoto, setRemoto] = useState<ComandoCatalogo[]>(() => remotoPorCuenta.get(account) ?? [])
  // La caché pinta al instante, pero no decide qué modos no aplican: eso solo lo sabe el daemon en vivo.
  const [fresco, setFresco] = useState(() => remotoPorCuenta.has(account))
  const initNames = useCommandStore((s) => s.initNames[account]) ?? SIN_NOMBRES

  useEffect(() => {
    let vivo = true
    const enMemoria = remotoPorCuenta.get(account)
    if (enMemoria) { setRemoto(enMemoria); setFresco(true) }
    else {
      setRemoto(leerCache(account))
      setFresco(false)
      void pedir(account).then((l) => { if (vivo && l) { setRemoto(l); setFresco(true) } })
    }
    return () => { vivo = false }
  }, [account])

  const catalogo = useMemo(() => fusionarCatalogo({ remoto, initNames, remotoFresco: fresco }), [remoto, initNames, fresco])
  useEffect(() => { useCommandStore.getState().setCatalogo(catalogo) }, [catalogo])
  return catalogo
}

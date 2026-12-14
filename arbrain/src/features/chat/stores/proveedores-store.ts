import { create } from 'zustand'
import { tr } from '@/shared/i18n'
import type { Proveedor, RespuestaProveedores } from '../lib/proveedores'

/**
 * Proveedores del selector (11 dic 2026). Como T3 Code: el selector abre al instante con lo último leído y pide
 * al servidor la lista fresca en cada apertura (modelos recién publicados aparecen sin recargar la app).
 * `estado: 'viejo'` = el daemon aún no publica /proveedores (corre la versión anterior hasta reiniciarse).
 */
interface Estado {
  proveedores: Proveedor[] | null
  estado: 'vacio' | 'cargando' | 'listo' | 'viejo' | 'error'
  error: string | null
  consultadoEn: string | null
  cargar: () => Promise<void>
}

let enVuelo: Promise<void> | null = null

export const useProveedores = create<Estado>((set) => ({
  proveedores: null,
  estado: 'vacio',
  error: null,
  consultadoEn: null,
  cargar: () => {
    if (enVuelo) return enVuelo
    set(s => ({ estado: s.proveedores ? s.estado : 'cargando' }))
    enVuelo = (async () => {
      try {
        const r = await fetch('/api/chat/proveedores', { cache: 'no-store' })
        const data = await r.json().catch(() => ({})) as Partial<RespuestaProveedores> & { error?: string }
        if (r.status === 404) { set(s => ({ estado: s.proveedores ? 'listo' : 'viejo', error: null })); return }
        if (!r.ok || !Array.isArray(data.proveedores)) throw new Error(data.error ? tr(data.error) : tr('No se pudo leer los proveedores ({estado})', { estado: r.status }))
        set({ proveedores: data.proveedores, estado: 'listo', error: null, consultadoEn: data.consultadoEn ?? null })
      } catch (e) {
        set(s => ({ estado: s.proveedores ? 'listo' : 'error', error: e instanceof Error ? e.message : tr('Sin respuesta del servidor') }))
      } finally { enVuelo = null }
    })()
    return enVuelo
  },
}))

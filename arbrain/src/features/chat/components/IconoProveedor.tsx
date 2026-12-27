'use client'
import { LogoArnes } from '@/shared/components/LogoArnes'
import { Bot, Route, ShieldOff } from 'lucide-react'
import { marcaDeCuenta, type Proveedor } from '../lib/proveedores'
import css from './selector-modelos.module.css'

/**
 * Marca de un proveedor (11 dic 2026): el arnés por glifo y, como el `showBadge` de T3 Code, la cuenta en una
 * insignia («g00», «yt») cuando hay más de una del mismo arnés. El pago por uso y «Sin filtro» conservan su señal.
 */
export function IconoProveedor({ proveedor: p, tamano = 16, conAlias = false }: { proveedor: Pick<Proveedor, 'id' | 'harness' | 'facturacion' | 'alias' | 'cuenta' | 'etiqueta'>; tamano?: number; conAlias?: boolean }) {
  const Glifo = p.id === 'sin-filtro' ? ShieldOff
    : p.facturacion === 'por-uso' ? Route
    : null
  const alias = p.facturacion === 'suscripcion' ? marcaDeCuenta(p) : null
  return (
    <span className={css.icono} data-arnes={p.facturacion === 'por-uso' ? 'por-uso' : p.harness} data-sin-filtro={p.id === 'sin-filtro' || undefined}
      style={{ width: tamano, height: tamano }} aria-hidden>
      {Glifo ? <Glifo size={Math.round(tamano * 0.85)} strokeWidth={2} />
        : <LogoArnes arnes={p.harness} tamano={tamano} respaldo={<Bot size={Math.round(tamano * 0.85)} />} />}
      {conAlias && alias && <span className={css.insignia}>{alias.slice(0, 3)}</span>}
    </span>
  )
}

'use client'
import { Bot, Hexagon, Orbit, Route, ShieldOff, Sparkle } from 'lucide-react'
import { marcaDeCuenta, type Proveedor } from '../lib/proveedores'
import css from './selector-modelos.module.css'

/**
 * Marca de un proveedor (11 dic 2026): el arnés por glifo y, como el `showBadge` de T3 Code, la cuenta en una
 * insignia («g00», «yt») cuando hay más de una del mismo arnés. Glifos propios de Arbrain, no logos de terceros.
 */
export function IconoProveedor({ proveedor: p, tamano = 16, conAlias = false }: { proveedor: Pick<Proveedor, 'id' | 'harness' | 'facturacion' | 'alias' | 'cuenta' | 'etiqueta'>; tamano?: number; conAlias?: boolean }) {
  const Glifo = p.id === 'sin-filtro' ? ShieldOff
    : p.facturacion === 'por-uso' ? Route
    : p.harness === 'claude' ? Sparkle
    : p.harness === 'codex' ? Hexagon
    : p.harness === 'antigravity' ? Orbit
    : Bot
  const alias = p.facturacion === 'suscripcion' ? marcaDeCuenta(p) : null
  return (
    <span className={css.icono} data-arnes={p.facturacion === 'por-uso' ? 'por-uso' : p.harness} data-sin-filtro={p.id === 'sin-filtro' || undefined}
      style={{ width: tamano, height: tamano }} aria-hidden>
      <Glifo size={Math.round(tamano * 0.85)} strokeWidth={2} />
      {conAlias && alias && <span className={css.insignia}>{alias.slice(0, 3)}</span>}
    </span>
  )
}

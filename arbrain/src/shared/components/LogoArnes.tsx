import type { ReactNode } from 'react'
import logos from './logos-arneses.json'

/** PNG locales sin red ni tinta heredada. Origen y SHA-256 en docs/business-os/logos-arneses.md. */
export function LogoArnes({ arnes, tamano = 16, respaldo = null, className }: {
  arnes?: string | null
  tamano?: number
  respaldo?: ReactNode
  className?: string
}) {
  const clave = arnes?.toLowerCase()
  if (!clave || !Object.hasOwn(logos, clave)) return respaldo
  return <img data-logo-arnes={clave} src={logos[clave as keyof typeof logos]} alt="" aria-hidden draggable={false}
    width={tamano} height={tamano} className={className}
    style={{ display: 'inline-block', verticalAlign: 'middle', flex: 'none', width: tamano, height: tamano, objectFit: 'contain' }} />
}

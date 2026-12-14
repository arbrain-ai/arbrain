import { CalendarDays, Clapperboard, Compass, HeartPulse, LineChart, Megaphone, Wallet, type LucideIcon } from 'lucide-react'
import type { IdOrgano } from './modelo'

/** El ícono de cada órgano (el lienzo y su panel). */
export const ICONO_ORGANO: Record<IdOrgano, LucideIcon> = {
  foco: Clapperboard, norte: Compass, dia: CalendarDays, marketing: Megaphone, numeros: LineChart, cuerpo: HeartPulse, dinero: Wallet,
}

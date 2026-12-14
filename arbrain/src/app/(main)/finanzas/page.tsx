import { FinancesPage } from '@/features/finances'
import { esRango } from '@/features/finances/lib/finanzas'
import { esEdicionCliente } from '@/lib/edicion'
import { FinanzasAlumnoSeccion } from '@/features/finanzas-alumno/Seccion'

export const metadata = { title: 'Finanzas · Arbrain' }

export default async function FinanzasRoute({ searchParams }: { searchParams: Promise<{ rango?: string; ver?: string }> }) {
  // Edición del alumno (26 nov 2026): sus finanzas, de su cerebro; nunca la sección de la instalación original.
  if (esEdicionCliente()) return <FinanzasAlumnoSeccion />
  const { rango, ver } = await searchParams
  return <FinancesPage rango={esRango(rango) ? rango : undefined} ver={ver === 'cobros' ? 'cobros' : undefined} />
}

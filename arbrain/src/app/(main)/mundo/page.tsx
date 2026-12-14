import { MundoSeccion } from '@/features/mundo/VistaMundo'
import type { InicioMundo } from '@/features/mundo/Globo'

export const metadata = { title: 'Mundo · Arbrain' }

const num = (v: string | string[] | undefined) => { const n = typeof v === 'string' ? Number(v) : NaN; return Number.isFinite(n) ? n : undefined }

/** /mundo?lon=127&lat=37.5&z=4&anio=1950&modo=2d (2 dic 2026): el globo abre donde se le pide; sin nada, donde se quedó. */
export default async function MundoRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams
  const anio = num(q.anio)
  const inicio: InicioMundo = {
    lon: num(q.lon), lat: num(q.lat), zoom: num(q.z),
    ...(q.modo === '2d' || q.modo === '3d' ? { modo: q.modo } : {}),
    ...(anio !== undefined ? { anio: Math.round(anio) } : q.anio === 'hoy' ? { anio: null } : {}),
  }
  return <MundoSeccion inicio={Object.values(inicio).some(v => v !== undefined) ? inicio : undefined} />
}

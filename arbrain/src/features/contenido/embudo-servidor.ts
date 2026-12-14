import 'server-only'
/**
 * «Su embudo» · lado servidor (19 nov 2026). Lee `contenido/youtube/intel/embudos/embudos.json` y
 * `datos/estado-semanal.json` del cerebro (nunca desde el cliente), con caché por fecha de modificación, y devuelve el
 * resumen de un canal por su `channel_id`. Sin ficha = `null` (la tarjeta lo dice; no se inventa). Desde el 5 dic funde
 * encima `datos/vivo.json` (lo que Opus 5.5 releyó cada semana de los canales que cambiaron; `scripts/vivo.py`).
 */
import { stat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { raiz } from './servidor'
import { competidorDe, fundirVivo, resumirEmbudo, type Competidor, type EmbudoCanal, type EstadoSemanalJson, type FichaEmbudoJson, type VivoJson } from './embudo'

const CARPETA = ['contenido', 'youtube', 'intel', 'embudos']
type Ficha = FichaEmbudoJson & { nombre?: string; idioma?: string }
type Indice = { por: Map<string, { ficha: Ficha; fecha: string }>; corte: string; estado: EstadoSemanalJson | null; firma: string }
let cache: Indice | null = null

async function mtime(p: string): Promise<number> { try { return (await stat(p)).mtimeMs } catch { return 0 } }

async function indice(): Promise<Indice | null> {
  const R = raiz()
  if (!R) return null
  const base = path.join(R, ...CARPETA)
  const pEmb = path.join(base, 'embudos.json'), pEst = path.join(base, 'datos', 'estado-semanal.json'), pViv = path.join(base, 'datos', 'vivo.json')
  const firma = `${R}|${await mtime(pEmb)}|${await mtime(pEst)}|${await mtime(pViv)}`
  if (cache?.firma === firma) return cache
  try {
    const emb = JSON.parse(await readFile(pEmb, 'utf8')) as { corte?: string; fichas?: Ficha[] }
    let estado: EstadoSemanalJson | null = null, vivo: VivoJson | null = null
    try { estado = JSON.parse(await readFile(pEst, 'utf8')) as EstadoSemanalJson } catch { /* sin estudio aún */ }
    try { vivo = JSON.parse(await readFile(pViv, 'utf8')) as VivoJson } catch { /* sin capa viva aún: las fichas curadas tal cual */ }
    const corteBase = emb.corte ?? ''
    const por = new Map<string, { ficha: Ficha; fecha: string }>()
    for (const f of emb.fichas ?? []) if (f?.channel_id) por.set(f.channel_id, fundirVivo(f, corteBase, estado, vivo))
    // El corte de la pantalla es el del último estudio que ya quedó leído (5 dic 2026: antes se quedaba en el 19 nov).
    const corte = [corteBase, vivo?.corte ?? ''].filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort().pop() ?? corteBase
    cache = { por, corte, estado, firma }
    return cache
  } catch { return null }
}

export async function leerEmbudoCanal(channelId: string): Promise<EmbudoCanal | null> {
  const i = await indice()
  const f = i?.por.get(channelId)
  return f && i ? resumirEmbudo(f.ficha, f.fecha, i.estado) : null
}

/** La lista de «Competidores»: un renglón por ficha de embudo (competencia y referentes del universo). */
export async function leerCompetidores(): Promise<{ corte: string; competidores: Competidor[] } | null> {
  const i = await indice()
  return i ? { corte: i.corte, competidores: [...i.por.values()].map(f => competidorDe(f.ficha, f.fecha)) } : null
}

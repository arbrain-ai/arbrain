/**
 * Enlaces `[[nota]]` de un documento (fase 3, 7 dic 2026): salientes resueltos contra los .md del repo que lo contiene
 * y entrantes (quién lo enlaza). rg con argumentos, cwd el repo, respetando su .gitignore. La lista de .md se cachea
 * 60 s por repo. Lo consume `GET /api/cabina/documento/enlaces`.
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { enlaces, enlazaA, nombreNota, resolverNota } from '@/features/cabina/documento/notion/wikilinks'
import { correr, raizGit } from './procesos'

const TTL = 60_000
const MAX_ENTRANTES = 50
const cache = new Map<string, { hasta: number; archivos: Promise<string[]> }>()

/** Los .md del repo (rutas absolutas), cacheados 60 s. */
export function mdDelRepo(repo: string, ahora = Date.now()): Promise<string[]> {
  const c = cache.get(repo)
  if (c && c.hasta > ahora) return c.archivos
  const archivos = correr('rg', ['--files', '-g', '*.md'], { cwd: repo, timeout: 15000, maxBuffer: 64_000_000 })
    .then(r => r.stdout.split('\n').filter(Boolean).map(rel => path.join(repo, rel)))
  if (cache.size > 20) cache.clear()
  cache.set(repo, { hasta: ahora + TTL, archivos })
  return archivos
}

export interface Saliente { texto: string; destino: string | null }
export interface Entrante { ruta: string; linea: number; contexto: string }

/** La carpeta raíz donde buscar: el repo git que contiene el documento o, fuera de git, su carpeta. */
export async function repoDe(real: string): Promise<string> {
  return (await raizGit(path.dirname(real))) ?? path.dirname(real)
}

export async function salientes(real: string, texto?: string): Promise<Saliente[]> {
  const md = texto ?? await readFile(real, 'utf8')
  const lista = enlaces(md)
  if (!lista.length) return []
  const archivos = await mdDelRepo(await repoDe(real))
  return lista.map(e => ({ texto: e.texto, destino: e.nota ? resolverNota(e.nota, path.dirname(real), archivos) : real }))
}

export async function entrantes(real: string): Promise<Entrante[]> {
  const repo = await repoDe(real)
  const nombre = nombreNota(real)
  const r = await correr('rg', ['--json', '-i', '--fixed-strings', '-g', '*.md', '--max-columns', '400', '-e', `[[${nombre}`, '.'], { cwd: repo, timeout: 15000, maxBuffer: 32_000_000 })
  const out: Entrante[] = []
  const vistos = new Set<string>()
  for (const l of r.stdout.split('\n')) {
    if (out.length >= MAX_ENTRANTES) break
    if (!l.startsWith('{"type":"match"')) continue
    try {
      const j = JSON.parse(l) as { data: { path: { text?: string }; lines: { text?: string }; line_number: number } }
      const rel = j.data.path.text, linea = j.data.lines.text
      if (!rel || linea == null) continue
      const abs = path.resolve(repo, rel)
      if (abs === real || vistos.has(abs) || !enlazaA(linea, nombre)) continue
      vistos.add(abs)
      out.push({ ruta: abs, linea: j.data.line_number, contexto: linea.trim().slice(0, 300) })
    } catch { /* línea parcial de rg */ }
  }
  return out
}

import { describe, expect, it } from 'vitest'
import { ajustesTrabajo, EXCLUIDOS_TRABAJO, leerConfig, perfilDeCron, perfilDeSubagente, SOMBRA_CRONS } from './perfil-trabajo.js'
import { ganchoClaude } from './cabina/harness/claude.js'

describe('perfil de trabajo (14 dic 2026)', () => {
  it('excluye RETRATO, MAPA, now y negocio; conserva CLAUDE.md y MEMORY.md', () => {
    const x = ajustesTrabajo().claudeMdExcludes.join(' ')
    for (const f of ['RETRATO.md', 'MAPA.md', 'now.md', 'negocio.md']) expect(x).toContain(f)
    expect(x).not.toMatch(/CLAUDE\.md|MEMORY\.md/)
    expect(EXCLUIDOS_TRABAJO.every(p => p.startsWith('**/'))).toBe(true) // vale en worktrees
  })
  it('sombra: solo los 3 crons de prueba y la delegación «perfil-sombra»', () => {
    const cfg = leerConfig({ CLAUDECLAW_PERFIL_TRABAJO: 'sombra' })
    expect(SOMBRA_CRONS).toHaveLength(3)
    for (const j of SOMBRA_CRONS) expect(perfilDeCron(j, cfg)).toBe('trabajo')
    expect(perfilDeCron('custom-rutina-diaria-video-del-mvvcobkh', cfg)).toBe('completo')
    expect(perfilDeSubagente('perfil-sombra-prueba', cfg)).toBe('trabajo')
    expect(perfilDeSubagente('correccion-A', cfg)).toBe('completo')
  })
  it('activo para todos, con excepciones; off apaga', () => {
    const activo = leerConfig({ CLAUDECLAW_PERFIL_TRABAJO: 'activo', CLAUDECLAW_PERFIL_COMPLETO: 'business-council' })
    expect(perfilDeCron('hipocampo', activo)).toBe('trabajo')
    expect(perfilDeCron('business-council', activo)).toBe('completo')
    expect(perfilDeSubagente('lo-que-sea', activo)).toBe('trabajo')
    const off = leerConfig({ CLAUDECLAW_PERFIL_TRABAJO: 'off' })
    expect(perfilDeCron('gmail-cleanup', off)).toBe('completo')
  })
  it('el subagente claude recibe la exclusión en el mismo --settings que su guardia', () => {
    const conGuardia = ganchoClaude({ guardia: 'g', contexto: 'trabajo' })
    const ajustes = JSON.parse(conGuardia[1])
    expect(ajustes.hooks.PreToolUse[0].hooks[0].command).toBe('g')
    expect(ajustes.claudeMdExcludes).toEqual([...EXCLUIDOS_TRABAJO])
    expect(JSON.parse(ganchoClaude({ contexto: 'trabajo' })[1])).toEqual(ajustesTrabajo())
    expect(ganchoClaude({})).toEqual([])
    expect(JSON.parse(ganchoClaude({ guardia: 'g' })[1]).claudeMdExcludes).toBeUndefined()
  })
})

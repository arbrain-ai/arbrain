import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { claude } from '../cabina/harness/claude.js'
import { argvTurno, elegirModelo, entornoHijo, extraerJson, lanzadorClaude, leerStream, llamarClaude } from './modelo.js'

/** Recorte de una salida real de `claude -p --output-format stream-json --verbose --tools ""` (2.1.321, 2 dic 2026). */
const REAL = [
  '{"type":"system","subtype":"init","cwd":"/private/tmp","session_id":"db1cbe87-b860-4864-ba59-038ece38b701","tools":[],"mcp_servers":[],"model":"claude-opus-5-5","permissionMode":"default","apiKeySource":"none","claude_code_version":"2.1.321"}',
  '{"type":"assistant","message":{"model":"claude-opus-5-5","id":"msg_1","type":"message","role":"assistant","content":[{"type":"text","text":"```json\\n{\\"ok\\": true}\\n```"}]},"session_id":"db1cbe87-b860-4864-ba59-038ece38b701"}',
  '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed"}}',
  '{"type":"result","subtype":"success","is_error":false,"duration_ms":780,"num_turns":1,"result":"```json\\n{\\"ok\\": true}\\n```","session_id":"db1cbe87-b860-4864-ba59-038ece38b701","total_cost_usd":0.004672,"usage":{"input_tokens":2,"cache_creation_input_tokens":548,"cache_read_input_tokens":0,"output_tokens":14}}',
]

describe('el modelo sale de un solo lugar (harness/claude.ts)', () => {
  it('sin override: el modeloDefault del adaptador; CABINA_MODELO_CLAUDE lo cambia; el override queda marcado', () => {
    const sinNada = elegirModelo(null, () => undefined)
    expect(sinNada).toEqual({ modelo: claude.modeloDefault(() => undefined), origen: 'modeloDefault de cabina/harness/claude.ts' })
    expect(sinNada.modelo).toBe('claude-opus-5-5')
    expect(elegirModelo(null, k => k === 'CABINA_MODELO_CLAUDE' ? 'claude-futuro-6' : undefined)).toEqual({ modelo: 'claude-futuro-6', origen: 'CABINA_MODELO_CLAUDE (proceso o arbrain/server/.env)' })
    expect(elegirModelo('claude-sonnet-5-5', () => undefined).origen).toMatch(/override/)
    expect(() => elegirModelo('rm -rf /', () => undefined)).toThrow(/inválido/)
  })
  it('argv de un turno: stream-json, el modelo, sin herramientas, sin MCP, sin settings, sin sesión y nunca --bare (forzaría llave de API)', () => {
    const a = argvTurno({ modelo: 'm', esfuerzo: 'high', sistema: 'S' })
    expect(a.slice(0, 4)).toEqual(['-p', '--output-format', 'stream-json', '--verbose'])
    expect(a.slice(a.indexOf('--model'), a.indexOf('--model') + 2)).toEqual(['--model', 'm'])
    expect(a.slice(a.indexOf('--tools'), a.indexOf('--tools') + 2)).toEqual(['--tools', ''])
    expect(a).toEqual(expect.arrayContaining(['--strict-mcp-config', '--no-session-persistence', '--effort', 'high', '--system-prompt', 'S']))
    expect(a).not.toContain('--bare')
  })
  it('el hijo no hereda la llave de API ni las marcas de la sesión padre, y recibe la cuenta que declara el adaptador', () => {
    const env = entornoHijo({ PATH: '/x', ANTHROPIC_API_KEY: 'sk-ant-x', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', HOME: '/h' }, k => k === 'CABINA_CLAUDE_CONFIG_DIR' ? '/cuenta-bro' : undefined)
    expect(env.ANTHROPIC_API_KEY).toBeUndefined()
    expect(env.CLAUDECODE).toBeUndefined()
    expect(env.CLAUDE_CODE_ENTRYPOINT).toBeUndefined()
    expect(env.HOME).toBe('/h')
    expect(env.CLAUDE_CONFIG_DIR).toBe('/cuenta-bro')
    expect(env.PATH.split(delimiter)[0]).toBe('/x')
  })
  it('lee el stream real con el lector del adaptador: modelo del init, credencial, herramientas, respuesta y costo', () => {
    expect(leerStream(REAL)).toEqual({ modeloEfectivo: 'claude-opus-5-5', apiKeySource: 'none', herramientas: 0, version: '2.1.321', sesion: 'db1cbe87-b860-4864-ba59-038ece38b701', final: '```json\n{"ok": true}\n```', error: null, tokens: 564, costoListaUsd: 0.004672, limite: null, utilizacion: null, estadoLimite: 'allowed' })
    expect(leerStream(['{"type":"result","subtype":"error_during_execution","is_error":true,"errors":["límite"]}']).error).toBe('límite')
  })
  it('límite allowed_warning vs rejected: allowed_warning NO detiene (anota utilización); rejected, otro estado o un error de límite SÍ', () => {
    const con = (info: string) => REAL.map(l => l.includes('rate_limit_event') ? `{"type":"rate_limit_event","rate_limit_info":${info}}` : l)
    // el evento real de Haiku 5.5 el 3 dic 2026 (ventana semanal al 82 %; overageStatus «rejected» no es el estado)
    const aviso = leerStream(con('{"status":"allowed_warning","resetsAt":1796598000,"rateLimitType":"seven_day","utilization":0.82,"overageStatus":"rejected","surpassedThreshold":0.75}'))
    expect(aviso).toMatchObject({ limite: null, utilizacion: 0.82, estadoLimite: 'allowed_warning', final: '```json\n{"ok": true}\n```' })
    expect(leerStream(con('{"status":"rejected","utilization":1}'))).toMatchObject({ limite: expect.stringMatching(/rate_limit_event rejected/), utilizacion: 1, estadoLimite: 'rejected' })
    expect(leerStream(con('{"status":"otro_estado"}')).limite).toMatch(/otro_estado/)
    expect(leerStream(con('{}')).limite).toMatch(/desconocido/)
    expect(leerStream(['{"type":"result","subtype":"success","is_error":true,"result":"Claude AI usage limit reached|1764720000"}']).limite).toMatch(/usage limit/)
  })
  it('extrae el JSON de un bloque o del texto suelto', () => {
    expect(extraerJson('bla ```json\n{"a":1}\n``` bla')).toEqual({ a: 1 })
    expect(extraerJson('primero {"b":[1,2]} y fin')).toEqual({ b: [1, 2] })
    expect(() => extraerJson('sin json')).toThrow()
  })
})

// El binario falso es un script de sh: Windows no lo ejecuta.
describe.skipIf(process.platform === 'win32')('lanzador real contra un binario `claude` falso', () => {
  const falso = (dormir = false) => {
    const dir = mkdtempSync(join(tmpdir(), 'claude-falso-'))
    const bin = join(dir, 'claude')
    writeFileSync(bin, [
      '#!/bin/sh',
      'cat > "$0.entrada"',
      ': > "$0.argv"; for a in "$@"; do printf "[%s]\\n" "$a" >> "$0.argv"; done',
      'if [ -n "$ANTHROPIC_API_KEY" ]; then echo llave > "$0.llave"; fi',
      dormir ? 'sleep 5' : '',
      `printf '%s\\n' '{"type":"system","subtype":"init","session_id":"s","model":"falso-1","tools":[],"apiKeySource":"none","claude_code_version":"0.0.1"}'`,
      `printf '%s\\n' '{"type":"result","subtype":"success","session_id":"s","result":"{\\"p\\": 0.4}","total_cost_usd":0.002,"usage":{"input_tokens":3,"output_tokens":2}}'`,
    ].join('\n'))
    chmodSync(bin, 0o755)
    return { dir, bin }
  }
  it('pasa el turno por stdin, el argv tal cual (con --tools vacío) y no filtra la llave', async () => {
    const f = falso()
    const lanzar = lanzadorClaude(entornoHijo({ PATH: `${f.dir}:/usr/bin:/bin`, ANTHROPIC_API_KEY: 'sk-ant-x' }, () => undefined))
    const s = await llamarClaude(lanzar, { modelo: 'falso-1', esfuerzo: 'medium', sistema: 'Eres un jugador.', entrada: 'turno 1: ¿qué haces?', tiempoMs: 10_000 })
    expect(s).toMatchObject({ modeloEfectivo: 'falso-1', apiKeySource: 'none', herramientas: 0, final: '{"p": 0.4}', error: null, codigo: 0 })
    expect(readFileSync(`${f.bin}.entrada`, 'utf8')).toBe('turno 1: ¿qué haces?')
    const argv = readFileSync(`${f.bin}.argv`, 'utf8')
    expect(argv).toContain('[--tools]\n[]\n')
    expect(argv).toContain('[--system-prompt]\n[Eres un jugador.]\n')
    expect(() => readFileSync(`${f.bin}.llave`)).toThrow()
  })
  it('corta la llamada al tope de tiempo y lo reporta como error', async () => {
    const f = falso(true)
    const lanzar = lanzadorClaude({ PATH: `${f.dir}:/usr/bin:/bin` })
    const s = await llamarClaude(lanzar, { modelo: 'falso-1', sistema: 's', entrada: 'x', tiempoMs: 300 })
    expect(s.error).toMatch(/código|cortado/)
    expect(s.final).toBe('')
  })
})

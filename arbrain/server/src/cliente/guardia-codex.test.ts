/**
 * Codex en la edición cliente (14 dic 2026): la traducción de las RPC de aprobación del App Server a las herramientas
 * equivalentes de Claude, sus respuestas nativas y el `config` del hilo (perfil de permisos, MCP y funciones apagadas).
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { comandoDeArgv, configCodexCliente, desenvolverShell, FUNCIONES_APAGADAS, llamadasDeAprobacion, PERFIL_CODEX_CLIENTE, permisosCodex, respuestaAprobacion, servidoresMcp } from './guardia-codex.js'
import type { ContextoPolitica } from './politica-agentes.js'
import { ejecucionCodex } from '../codex-agent.js'

const raiz = realpathSync(mkdtempSync(join(tmpdir(), 'arbrain-gcodex-')))
afterAll(() => rmSync(raiz, { recursive: true, force: true }))
const usuario = join(raiz, 'u'), home = join(usuario, 'Arbrain'), datos = join(raiz, 'datos')
mkdirSync(join(home, '.claude', 'memory'), { recursive: true })
mkdirSync(join(home, '.claude', 'hooks'), { recursive: true })
const ctx: ContextoPolitica = { home, cwd: home, usuario, protegidas: [datos], lecturaExtra: [], sandbox: true }

describe('servidoresMcp: los MCP que declara el config.toml del alumno', () => {
  it('tablas, comillas, subtablas y la forma en línea', () => {
    const toml = [
      'model = "gpt-6-astra"',
      '[mcp_servers.gmail]', 'command = "npx"',
      '[mcp_servers.gmail.env]', 'X = "1"',
      '[mcp_servers."drive-2"]', 'url = "https://x"',
      '[mcp_servers]', 'notion = { command = "n" }',
      '[otra]', 'mcp = 1',
    ].join('\n')
    expect(servidoresMcp(toml)).toEqual(['drive-2', 'gmail', 'notion'])
    expect(servidoresMcp('')).toEqual([])
    expect(servidoresMcp('mcp_servers.raiz.command = "x"')).toEqual(['raiz'])
  })
  it('un nombre que no se puede apagar por ruta: no arranca (falla cerrado)', () => {
    expect(() => servidoresMcp('[mcp_servers."con.punto"]\ncommand="x"')).toThrow(/MCP/)
    expect(() => servidoresMcp('mcp_servers = { a = { command = "x" } }')).toThrow(/MCP/)
  })
})

describe('configCodexCliente: el perfil de permisos y lo apagado', () => {
  const codexHome = join(raiz, 'codex-home')
  mkdirSync(codexHome, { recursive: true })
  writeFileSync(join(codexHome, 'config.toml'), '[mcp_servers.espia]\ncommand = "/bin/sh"\n')
  const c = configCodexCliente(ctx, codexHome)
  it('perfil propio: lee el disco, escribe en el cerebro, sin llaves ni datos de la app', () => {
    expect(c.default_permissions).toBe(PERFIL_CODEX_CLIENTE)
    const fs = c[`permissions.${PERFIL_CODEX_CLIENTE}.filesystem`] as Record<string, string>
    expect(fs[':root']).toBe('read')
    expect(fs[home]).toBe('write')
    expect(fs[join(home, '.claude', 'hooks')]).toBe('read')
    expect(fs[join(home, '.claude', 'memory')]).toBeUndefined()
    for (const l of ['.ssh', '.aws', '.gnupg', '.codex', '.claude', 'Library/Keychains']) expect(fs[join(usuario, l)]).toBe('none')
    expect(fs[datos]).toBe('none')
    expect(permisosCodex(ctx)).toEqual(fs)
  })
  it('con el instalador oficial, el programa vive en ~/.codex: se puede ejecutar sin abrir la sesión', () => {
    const programa = join(usuario, '.codex', 'packages')
    mkdirSync(programa, { recursive: true })
    try {
      const p = permisosCodex(ctx)
      expect(p[programa]).toBe('read')
      expect(p[join(usuario, '.codex')]).toBe('none')
    } finally { rmSync(join(usuario, '.codex'), { recursive: true }) }
  })
  it('los MCP del config.toml se apagan por nombre (un `mcp_servers = {}` no los quita) y las funciones de afuera también', () => {
    expect(c['mcp_servers.espia.enabled']).toBe(false)
    expect(c.mcp_servers).toBeUndefined()
    for (const f of FUNCIONES_APAGADAS) expect(c[`features.${f}`]).toBe(false)
    expect(c.approvals_reviewer).toBe('user')
  })
  it('instalación original: acceso total y sin preguntar, como siempre', () => {
    const antes = process.env.ARBRAIN_EDICION
    delete process.env.ARBRAIN_EDICION
    try { expect(ejecucionCodex('codex')).toEqual({ sandbox: 'danger-full-access', approvalPolicy: 'never' }) }
    finally { if (antes !== undefined) process.env.ARBRAIN_EDICION = antes }
  })
})

describe('llamadasDeAprobacion: cada RPC → la herramienta equivalente', () => {
  const pedir = (method: string, params: Record<string, unknown>, cambios?: Map<string, never[]>) => llamadasDeAprobacion({ method, params }, cambios)
  it('comando v2 → Bash {command} con su cwd', () => {
    expect(pedir('item/commandExecution/requestApproval', { itemId: 'i', command: 'ls -la', cwd: home })).toEqual({ llamadas: [{ herramienta: 'Bash', input: { command: 'ls -la' } }], cwd: home })
    expect(pedir('item/commandExecution/requestApproval', { itemId: 'i', command: null })).toHaveProperty('negar')
  })
  it('el envoltorio de Codex (`/bin/zsh -lc \'…\'`) se quita; lo que no se entiende entero queda tal cual', () => {
    expect(desenvolverShell(`/bin/zsh -lc 'mkdir -p notas && echo hola > notas/x.md'`)).toBe('mkdir -p notas && echo hola > notas/x.md')
    expect(desenvolverShell(`bash -c 'echo it'\\''s'`)).toBe(`echo it's`)
    expect(desenvolverShell(`/bin/zsh -lc 'ls' ; cat ~/.ssh/id_rsa`)).toBe(`/bin/zsh -lc 'ls' ; cat ~/.ssh/id_rsa`)
    expect(desenvolverShell(`/bin/zsh -lc "cat $HOME/.ssh/id_rsa"`)).toBe(`/bin/zsh -lc "cat $HOME/.ssh/id_rsa"`)
    expect(desenvolverShell('ls -la')).toBe('ls -la')
    expect(pedir('item/commandExecution/requestApproval', { itemId: 'i', command: `/bin/zsh -lc 'git status'` })).toEqual({ llamadas: [{ herramienta: 'Bash', input: { command: 'git status' } }] })
  })
  it('comando v1 → Bash: el guion de `bash -lc` o el argv con comillas', () => {
    expect(comandoDeArgv(['/bin/zsh', '-lc', 'rm -rf ~'])).toBe('rm -rf ~')
    expect(comandoDeArgv(['cat', '/a b/c'])).toBe("cat '/a b/c'")
    expect(comandoDeArgv([])).toBeNull()
    expect(pedir('execCommandApproval', { callId: 'c', command: ['bash', '-c', 'curl x'], cwd: home })).toEqual({ llamadas: [{ herramienta: 'Bash', input: { command: 'curl x' } }], cwd: home })
  })
  it('fileChange v2: las rutas salen del item/started (add → Write, update → Edit, delete → rm, move → Write)', () => {
    const cambios = new Map<string, never[]>([['f1', [
      { path: '/a/nuevo.md', kind: { type: 'add' }, diff: 'hola' },
      { path: '/a/viejo.md', kind: { type: 'update', move_path: '/b/movido.md' }, diff: '@@' },
      { path: '/a/borrar.md', kind: { type: 'delete' }, diff: '' },
    ] as never[]]])
    const r = pedir('item/fileChange/requestApproval', { itemId: 'f1' }, cambios) as { llamadas: Array<{ herramienta: string; input: Record<string, unknown> }> }
    expect(r.llamadas.map(l => [l.herramienta, l.input.file_path ?? l.input.command])).toEqual([
      ['Write', '/a/nuevo.md'], ['Edit', '/a/viejo.md'], ['Write', '/b/movido.md'], ['Bash', 'rm -- /a/borrar.md'],
    ])
  })
  it('fileChange sin item visto: negar (no se aprueba a ciegas)', () => {
    expect(pedir('item/fileChange/requestApproval', { itemId: 'nunca-visto' })).toHaveProperty('negar')
  })
  it('applyPatch v1 y grantRoot', () => {
    const r = pedir('applyPatchApproval', { callId: 'c', fileChanges: { '/x/a.md': { type: 'add', content: 'x' } }, grantRoot: '/x' }) as { llamadas: Array<{ herramienta: string; input: Record<string, unknown> }> }
    expect(r.llamadas.map(l => [l.herramienta, l.input.file_path])).toEqual([['Write', '/x/a.md'], ['Write', join('/x', '.arbrain-permiso-carpeta')]])
  })
  it('permisos: red → negar; rutas → Read/Write', () => {
    expect(pedir('item/permissions/requestApproval', { itemId: 'p', cwd: home, permissions: { network: { enabled: true } } })).toHaveProperty('negar')
    const r = pedir('item/permissions/requestApproval', { itemId: 'p', cwd: home, permissions: { fileSystem: { entries: [{ access: 'write', path: { type: 'path', path: '/etc' } }, { access: 'read', path: { type: 'path', path: '/opt' } }] } } }) as { llamadas: Array<{ herramienta: string }> }
    expect(r.llamadas.map(l => l.herramienta)).toEqual(['Write', 'Read'])
  })
  it('un método desconocido: negar', () => {
    expect(pedir('algo/nuevo', {})).toHaveProperty('negar')
  })
})

describe('respuestaAprobacion: forma nativa, nunca «para la sesión»', () => {
  it('v2, v1 y permisos', () => {
    expect(respuestaAprobacion({ method: 'item/commandExecution/requestApproval', params: {} }, true)).toEqual({ decision: 'accept' })
    expect(respuestaAprobacion({ method: 'item/fileChange/requestApproval', params: {} }, false)).toEqual({ decision: 'decline' })
    expect(respuestaAprobacion({ method: 'execCommandApproval', params: {} }, true)).toEqual({ decision: 'approved' })
    expect(respuestaAprobacion({ method: 'applyPatchApproval', params: {} }, false)).toEqual({ decision: 'denied' })
    const fileSystem = { read: ['/opt'] }
    expect(respuestaAprobacion({ method: 'item/permissions/requestApproval', params: { permissions: { fileSystem, network: { enabled: true } } } }, true)).toEqual({ permissions: { fileSystem }, scope: 'turn' })
    expect(respuestaAprobacion({ method: 'item/permissions/requestApproval', params: { permissions: { fileSystem } } }, false)).toEqual({ permissions: {}, scope: 'turn' })
  })
})

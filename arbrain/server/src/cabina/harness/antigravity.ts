/**
 * Antigravity CLI sin pantalla (11 dic 2026, agy 1.5.29): `agy -p <prompt> --output-format stream-json`. Reanuda con
 * `--conversation <id>` (el id sale del evento `init`), recibe `--effort` y `--model`. La cuenta es la de Google que
 * guardó `agy login` en el llavero: Arbrain no pasa ni lee token. Distinto del arnés `gemini` (Gemini CLI con llave).
 * Eventos: `init` → `step_update` (agent_response con `text_delta`; tool con `tool_info`) → `result`.
 */
import { json, modeloSimple, num, obj, str, type Adaptador, type Evento, type Permisos } from './tipos.js'
import { posicional } from './claude.js'

const permisos = (p: Permisos) => p === 'bypass' ? ['--dangerously-skip-permissions'] : ['--mode', p === 'acceptEdits' ? 'accept-edits' : 'auto']
/** Perfil lectura: `--mode plan` (planea sin ejecutar). */
const modo = (p: { permisos: Permisos; perfil?: string }) => p.perfil === 'lectura' ? ['--mode', 'plan'] : permisos(p.permisos)
const modelo = (m: string | null) => m ? ['--model', m] : []
/** agy acepta none|low|medium|high|xhigh|max: el esfuerzo de Arbrain pasa tal cual. */
const esfuerzo = (e: string | null | undefined) => e ? ['--effort', e] : []

/** Lo que la herramienta toca, recortado: comando, archivo, patrón o URL. */
function detalleDe(params: Record<string, unknown>): string | undefined {
  for (const k of ['CommandLine', 'AbsolutePath', 'TargetFile', 'Url', 'Query', 'Pattern', 'SearchPath']) {
    const v = str(params[k])
    if (v) return v.slice(0, 160)
  }
  return undefined
}

export const antigravity: Adaptador = {
  nombre: 'antigravity',
  binario: 'agy',
  modeloDefault: env => env('CABINA_MODELO_ANTIGRAVITY') || null,
  modeloOk: modeloSimple,
  recibeEsfuerzo: true,
  sesionPropia: false,
  perfiles: ['total', 'lectura'],
  lanzar: p => ['-p', posicional(p.encargo), '--output-format', 'stream-json', ...modelo(p.modelo), ...esfuerzo(p.esfuerzo), ...modo(p)],
  reanudar: p => ['-p', posicional(p.texto), '--conversation', p.sesion, '--output-format', 'stream-json', ...modelo(p.modelo), ...esfuerzo(p.esfuerzo), ...modo(p)],
  leerEvento: l => {
    const d = json(l)
    if (!d) return null
    if (d.event === 'init') { const s = str(d.conversation_id); return s ? { sesion: s } : null }
    if (d.event === 'step_update') {
      const s = obj(d.step_update)
      if (s.step_type === 'agent_response') { const t = str(s.text_delta); return t ? { texto: t, delta: true } : null }
      if (s.step_type === 'tool' && s.state === 'ACTIVE') {
        const info = obj(s.tool_info)
        const detalle = detalleDe(obj(info.parameters))
        return { herramienta: str(s.tool_name) ?? str(info.name) ?? 'herramienta', ...(detalle ? { detalle } : {}) }
      }
      return null
    }
    if (d.event === 'result') {
      const r = obj(d.result)
      const e: Evento = { fin: true, tokens: num(obj(r.usage).total_tokens) }
      const final = str(r.response)?.trim()
      if (final) e.final = final
      if (r.status && r.status !== 'SUCCESS') e.error = str(r.error) ?? str(obj(r.error).message) ?? String(r.status)
      return e
    }
    if (d.event === 'error') return { error: str(d.message) ?? str(obj(d.error).message) ?? 'error' }
    return null
  },
  interactivo: (s, m, e) => ['--conversation', s, ...modelo(m), ...esfuerzo(e)],
}

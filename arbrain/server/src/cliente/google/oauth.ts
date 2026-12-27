/**
 * OAuth 2.0 de Google para apps de escritorio (16 dic 2026): PKCE S256, redirección a loopback `127.0.0.1:<puerto>`,
 * intercambio, refresco y revocación (developers.google.com/identity/protocols/oauth2/native-app, leído el 16 dic 2026).
 *
 * El `client_secret` de un cliente «App de escritorio» no es confidencial para Google (cliente público); se manda si el
 * cliente lo trae porque su endpoint de token lo sigue pidiendo a muchos clientes de escritorio. Aun así nunca sale del
 * daemon: no viaja a la UI, ni a agentes, ni a logs. `fetch` es inyectable: las pruebas usan un Google simulado.
 */
import { createHash, randomBytes } from 'node:crypto'

export const URL_AUTORIZAR = 'https://accounts.google.com/o/oauth2/v2/auth'
export const URL_TOKEN = 'https://oauth2.googleapis.com/token'
export const URL_REVOCAR = 'https://oauth2.googleapis.com/revoke'
const EMISORES = new Set(['accounts.google.com', 'https://accounts.google.com'])

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

const b64url = (b: Buffer) => b.toString('base64url')

export function nuevoPkce(): { verificador: string; reto: string } {
  const verificador = b64url(randomBytes(48))
  return { verificador, reto: b64url(createHash('sha256').update(verificador).digest()) }
}

export const nuevoEstado = () => b64url(randomBytes(24))

export interface ParametrosAutorizar {
  clientId: string
  redirect: string
  alcances: readonly string[]
  reto: string
  estado: string
  pista?: string | null
}

export function urlAutorizar(p: ParametrosAutorizar): string {
  const q = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirect,
    response_type: 'code',
    scope: p.alcances.join(' '),
    code_challenge: p.reto,
    code_challenge_method: 'S256',
    state: p.estado,
    // offline + consent: Google entrega refresh_token y la persona ve los permisos que se piden en esta vuelta.
    access_type: 'offline',
    prompt: 'consent',
  })
  if (p.pista) q.set('login_hint', p.pista)
  return `${URL_AUTORIZAR}?${q.toString()}`
}

export interface RespuestaToken {
  access_token: string
  expires_in: number
  refresh_token?: string
  scope?: string
  id_token?: string
}

/** Fallo de Google o de red, con el `code` del contrato. Nunca lleva tokens en el mensaje. */
export class FalloGoogle extends Error {
  constructor(public code: string, public extra: Record<string, unknown> = {}) { super(code) }
}

const ERRORES_TOKEN: Record<string, string> = {
  invalid_grant: 'invalid_grant',
  invalid_client: 'credencial_invalida',
  unauthorized_client: 'credencial_invalida',
  redirect_uri_mismatch: 'redirect_uri_mismatch',
  invalid_scope: 'scope_insuficiente',
  org_internal: 'org_internal',
  admin_policy_enforced: 'admin_policy_enforced',
}

async function postForm(f: Fetch, url: string, campos: Record<string, string | undefined>): Promise<Response> {
  const cuerpo = new URLSearchParams()
  for (const [k, v] of Object.entries(campos)) if (v !== undefined) cuerpo.set(k, v)
  try {
    return await f(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: cuerpo.toString(), signal: AbortSignal.timeout(15_000) })
  } catch { throw new FalloGoogle('sin_red') }
}

async function token(f: Fetch, campos: Record<string, string | undefined>): Promise<RespuestaToken> {
  const r = await postForm(f, URL_TOKEN, campos)
  let j: Record<string, unknown> = {}
  try { j = await r.json() as Record<string, unknown> } catch { /* cuerpo raro */ }
  if (!r.ok || typeof j.access_token !== 'string') {
    const e = typeof j.error === 'string' ? j.error : ''
    throw new FalloGoogle(ERRORES_TOKEN[e] ?? (r.status === 429 ? 'cuota' : 'google'))
  }
  return { access_token: j.access_token, expires_in: Number(j.expires_in) || 3600, refresh_token: typeof j.refresh_token === 'string' ? j.refresh_token : undefined, scope: typeof j.scope === 'string' ? j.scope : undefined, id_token: typeof j.id_token === 'string' ? j.id_token : undefined }
}

export interface Cliente { clientId: string; clientSecret?: string }

export const intercambiar = (f: Fetch, c: Cliente, codigo: string, verificador: string, redirect: string) =>
  token(f, { grant_type: 'authorization_code', code: codigo, code_verifier: verificador, redirect_uri: redirect, client_id: c.clientId, client_secret: c.clientSecret })

export const refrescar = (f: Fetch, c: Cliente, refresh: string) =>
  token(f, { grant_type: 'refresh_token', refresh_token: refresh, client_id: c.clientId, client_secret: c.clientSecret })

/** Revoca en Google. Un token ya inválido (400 invalid_token) cuenta como revocado. Devuelve false solo sin red o 5xx. */
export async function revocar(f: Fetch, tok: string): Promise<boolean> {
  try {
    const r = await postForm(f, URL_REVOCAR, { token: tok })
    return r.ok || r.status === 400
  } catch { return false }
}

export interface Identidad { correo: string; sub: string }

/**
 * Lee el id_token que llegó DIRECTO del endpoint de token por HTTPS (Google: en ese caso la firma no hace falta
 * validarla), pero sí comprueba emisor, audiencia, vigencia y correo verificado.
 */
export function identidadDe(idToken: string | undefined, clientId: string, ahoraMs: number): Identidad {
  if (!idToken) throw new FalloGoogle('google', { motivo: 'sin_id_token' })
  let p: Record<string, unknown>
  try { p = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown> } catch { throw new FalloGoogle('google', { motivo: 'id_token_ilegible' }) }
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud]
  if (!EMISORES.has(String(p.iss)) || !aud.includes(clientId)) throw new FalloGoogle('google', { motivo: 'id_token_ajeno' })
  if (typeof p.exp !== 'number' || p.exp * 1000 < ahoraMs - 60_000) throw new FalloGoogle('google', { motivo: 'id_token_vencido' })
  if (typeof p.email !== 'string' || !p.email || p.email_verified === false || typeof p.sub !== 'string') throw new FalloGoogle('google', { motivo: 'id_token_sin_correo' })
  return { correo: p.email.toLowerCase(), sub: p.sub }
}

/** Errores de las APIs (Gmail, Calendar, Drive) → código del contrato. */
export async function falloApi(r: Response): Promise<FalloGoogle> {
  let e: { errors?: { reason?: string }[]; details?: { reason?: string; metadata?: Record<string, string> }[]; status?: string } = {}
  try { e = ((await r.json()) as { error?: typeof e }).error ?? {} } catch { /* sin cuerpo */ }
  const razones = new Set([...(e.errors ?? []).map(x => x.reason), ...(e.details ?? []).map(x => x.reason)])
  if (r.status === 401) return new FalloGoogle('invalid_grant')
  if (razones.has('accessNotConfigured') || razones.has('SERVICE_DISABLED')) {
    const meta = (e.details ?? []).find(d => d.reason === 'SERVICE_DISABLED')?.metadata ?? {}
    return new FalloGoogle('api_disabled', { api: meta.service ?? null, proyecto: (meta.consumer ?? '').replace(/^projects\//, '') || null })
  }
  if (r.status === 429 || razones.has('rateLimitExceeded') || razones.has('userRateLimitExceeded') || razones.has('RATE_LIMIT_EXCEEDED')) return new FalloGoogle('cuota')
  if (r.status === 403 && (razones.has('insufficientPermissions') || razones.has('ACCESS_TOKEN_SCOPE_INSUFFICIENT') || e.status === 'PERMISSION_DENIED')) return new FalloGoogle('scope_insuficiente')
  return new FalloGoogle('google', { status: r.status })
}

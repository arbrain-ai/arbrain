import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { analizarUmbral, anotarMedicion, decidirAutocompactacion, DESBORDE, politicaDesdeEntorno, POLITICA_POR_DEFECTO, type RegistroContexto } from './autocompactacion.js'
import type { MedicionContexto } from './codex-compact.js'

const AHORA = 1_000_000
const m = (pct: number, o: Partial<MedicionContexto> = {}): MedicionContexto => ({ usados: Math.round(pct * 200_000), ventana: 200_000, fuente: 'turno', en: AHORA - 1_000, ...o })
const en80 = politicaDesdeEntorno({ ARBRAIN_AUTOCOMPACT_ANTIGRAVITY: '80', ARBRAIN_AUTOCOMPACT_OPENCODE: '80', ARBRAIN_AUTOCOMPACT_CODEX: 'off' })

describe('autocompactación configurable y consciente del motor', () => {
  it('por defecto Claude y Codex se dejan al motor (ya autocompactan) y Arbrain no dispara una segunda vez', () => {
    for (const proveedor of ['claude', 'codex', 'abliterated'] as const) {
      expect(decidirAutocompactacion({ proveedor, medicion: m(0.95), compactarNativo: true, turnoEnCurso: false, ahora: AHORA }).accion).toBe('dejar-al-motor')
    }
    expect(decidirAutocompactacion({ proveedor: 'antigravity', medicion: m(0.95), compactarNativo: true, turnoEnCurso: false, ahora: AHORA }).accion).toBe('nada')
  })

  it('el entorno la configura por proveedor: porcentaje, nativo u off', () => {
    expect(en80.antigravity).toMatchObject({ modo: 'arbrain', umbral: 0.8, rearme: 0.6 })
    expect(en80.codex.modo).toBe('apagado')
    expect(politicaDesdeEntorno({ ARBRAIN_AUTOCOMPACT_QWEN: '99' }).qwen).toEqual(POLITICA_POR_DEFECTO.qwen) // fuera de rango: se ignora
  })

  it('dispara al umbral con la vía que tiene el motor: nativa en Antigravity, continuidad en OpenCode', () => {
    expect(decidirAutocompactacion({ proveedor: 'antigravity', medicion: m(0.79), compactarNativo: true, turnoEnCurso: false, ahora: AHORA }, en80).accion).toBe('nada')
    expect(decidirAutocompactacion({ proveedor: 'antigravity', medicion: m(0.82), compactarNativo: true, turnoEnCurso: false, ahora: AHORA }, en80)).toMatchObject({ accion: 'compactar', via: 'nativo' })
    expect(decidirAutocompactacion({ proveedor: 'opencode', medicion: m(0.82), compactarNativo: false, turnoEnCurso: false, ahora: AHORA }, en80)).toMatchObject({ accion: 'compactar', via: 'continuidad', semilla: false })
    // Híbrida por defecto donde se midió la pérdida (Codex); en otro motor nativo, solo si se pide.
    const codex80 = politicaDesdeEntorno({ ARBRAIN_AUTOCOMPACT_CODEX: '80' })
    expect(decidirAutocompactacion({ proveedor: 'codex', medicion: m(0.82), compactarNativo: true, turnoEnCurso: false, ahora: AHORA }, codex80)).toMatchObject({ via: 'nativo', semilla: true })
    expect(decidirAutocompactacion({ proveedor: 'antigravity', medicion: m(0.82), compactarNativo: true, turnoEnCurso: false, ahora: AHORA }, en80)).toMatchObject({ via: 'nativo', semilla: false })
    expect(decidirAutocompactacion({ proveedor: 'codex', medicion: m(0.95), compactarNativo: true, turnoEnCurso: false, ahora: AHORA }).razon).toMatch(/siembra la semilla/)
  })

  it('no decide sobre lo que no midió: sin ventana, estimación del motor, medición vieja o turno en curso', () => {
    const base = { proveedor: 'antigravity' as const, compactarNativo: true, ahora: AHORA }
    expect(decidirAutocompactacion({ ...base, medicion: null, turnoEnCurso: false }, en80).razon).toMatch(/desconocido/)
    expect(decidirAutocompactacion({ ...base, medicion: m(0.9, { ventana: null }), turnoEnCurso: false }, en80).accion).toBe('nada')
    expect(decidirAutocompactacion({ ...base, medicion: m(0.9, { fuente: 'estimacion-motor' }), turnoEnCurso: false }, en80).razon).toMatch(/estimación/)
    expect(decidirAutocompactacion({ ...base, medicion: m(0.9, { en: AHORA - 3_600_000 }), turnoEnCurso: false }, en80).razon).toMatch(/vieja/)
    expect(decidirAutocompactacion({ ...base, medicion: m(0.9), turnoEnCurso: true }, en80).razon).toMatch(/a mitad/)
  })

  it('histéresis y freno: no insiste si la última no liberó contexto ni vuelve a disparar sin rearmarse', () => {
    const base = { proveedor: 'antigravity' as const, compactarNativo: true, turnoEnCurso: false, ahora: AHORA }
    expect(decidirAutocompactacion({ ...base, medicion: m(0.85), ultima: { veredicto: 'sin-caida', uso: 0.85 } }, en80).razon).toMatch(/no liberó/)
    expect(decidirAutocompactacion({ ...base, medicion: m(0.85), ultima: { veredicto: 'verificada', uso: 0.7 } }, en80).razon).toMatch(/histéresis/)
    expect(decidirAutocompactacion({ ...base, medicion: m(0.85), ultima: { veredicto: 'verificada', uso: 0.5 } }, en80).accion).toBe('nada')
  })
})

/** El dato real del 15 dic (sonda de canarios con control): compactar a ~5 % de uso dejó recall 0/6 (control: 6/6). */
const REAL: RegistroContexto = { t: 1, conversacion: 'sonda-real', proveedor: 'codex', modelo: 'gpt-6-luna', ventana: 258_400, usados: 12_237, compactacion: { usoAlDisparar: 13_043 / 258_400, veredicto: 'verificada', caidaPct: 6.2, recall: 0, costoTokens: null } }

/** Conversaciones SINTÉTICAS para ejercitar el método (no para concluir): crecen hasta desbordar y el recall de cada
 *  compactación baja según el uso al dispararla. El modelo de recall es una suposición declarada, no un dato. */
function sinteticas(n: number, recall: (uso: number) => number): RegistroContexto[] {
  const out: RegistroContexto[] = []
  let t = 0
  for (let c = 0; c < n; c++) {
    for (let paso = 0; paso <= 20; paso++) {
      const uso = 0.4 + paso * 0.03 + (c % 5) * 0.005
      out.push({ t: t++, conversacion: `sim-${c}`, proveedor: 'antigravity', modelo: 'sim', ventana: 100_000, usados: Math.round(uso * 100_000), ...(uso >= 1 ? { desborde: true } : {}) })
    }
    for (const u of [0.6, 0.7, 0.8, 0.9]) out.push({ t: t++, conversacion: `sim-c-${c}-${u}`, proveedor: 'antigravity', modelo: 'sim', ventana: 100_000, usados: 30_000, compactacion: { usoAlDisparar: u, veredicto: 'verificada', caidaPct: 60, recall: recall(u), costoTokens: Math.round(u * 100_000) } })
  }
  return out
}

describe('medición de la hipótesis del 80 %', () => {
  it('con los datos reales de hoy no alcanza: el 80 % sigue siendo hipótesis', () => {
    const a = analizarUmbral([REAL])
    expect(a.veredicto80).toBe('sin-datos')
    expect(a.suficiente).toBe(false)
    expect(a.nota).toMatch(/Faltan datos: 1 de 30/)
  })

  it('con datos suficientes el método decide, y su veredicto depende de los datos (no de la hipótesis)', () => {
    // Suposición A: el resumen sale mejor a 80 % y se desploma a 90 % → confirma 80 %.
    const a = analizarUmbral(sinteticas(10, u => ({ 0.6: 0.5, 0.7: 0.6, 0.8: 0.85, 0.9: 0.3 } as Record<number, number>)[u]))
    expect(a.suficiente).toBe(true)
    expect(a.veredicto80).toBe('confirmado')
    // Suposición B: compactar temprano pierde mucho más que tarde → descarta 80 % y propone 90 %.
    const b = analizarUmbral(sinteticas(10, u => u >= 0.9 ? 0.95 : u >= 0.8 ? 0.4 : 0.2))
    expect(b.veredicto80).toBe('descartado')
    expect(b.mejor).toBe(0.9)
  })

  it('cuenta los desbordes que un umbral habría evitado', () => {
    const a = analizarUmbral(sinteticas(5, () => 0.8))
    const r80 = a.resultados.find(r => r.umbral === 0.8)!
    expect(r80.desbordesEvitables).toBeGreaterThan(0)
    expect(r80.desbordesNoEvitados).toBe(0)
    expect(r80.disparos).toBe(5)
  })
})

describe('registro de la medición', () => {
  it('apagado por defecto; con ARBRAIN_MEDIR_CONTEXTO=1 anota un renglón sin contenido', () => {
    const ruta = path.join(mkdtempSync(path.join(os.tmpdir(), 'f4-med-')), 'm.jsonl')
    expect(anotarMedicion(ruta, REAL, {})).toBe(false)
    expect(existsSync(ruta)).toBe(false)
    expect(anotarMedicion(ruta, REAL, { ARBRAIN_MEDIR_CONTEXTO: '1' })).toBe(true)
    expect(JSON.parse(readFileSync(ruta, 'utf8').trim())).toEqual(REAL)
  })
  it('reconoce el desborde de contexto en los mensajes de error de los motores', () => {
    for (const t of ['context_length_exceeded', 'prompt is too long: 210000 tokens', 'Your input exceeds the context window of this model']) expect(DESBORDE.test(t), t).toBe(true)
    expect(DESBORDE.test('rate limit reached')).toBe(false)
  })
})

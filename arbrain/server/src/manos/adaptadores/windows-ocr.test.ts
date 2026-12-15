import { afterAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { argsCompilarManos, asegurarBinario, ClienteWindows, DIR_FUENTE, huellaFuente } from './windows.js'

describe('OCR de Windows: cómo se compila el helper', () => {
  it('compila OcrWindows.cs con los metadatos WinRT de Windows y sin descargar nada', () => {
    const args = argsCompilarManos('C:\\cache\\x', DIR_FUENTE(), 'C:\\cache\\x\\ManosWindows.exe')
    expect(args.some(a => a.endsWith('OcrWindows.cs'))).toBe(true)
    expect(args.some(a => a.endsWith('ManosWindows.cs'))).toBe(true)
    expect(args.some(a => a.endsWith('GenerarInterop.cs'))).toBe(false)
    for (const m of ['Foundation', 'Graphics', 'Globalization', 'Media', 'Storage']) expect(args.some(a => a.endsWith(`Windows.${m}.winmd`))).toBe(true)
    expect(args.some(a => a.endsWith('System.Runtime.dll'))).toBe(true)
  })

  it('un cambio en OcrWindows.cs recompila el helper (entra en la huella)', () => {
    const copia = mkdtempSync(join(tmpdir(), 'ocr-huella-'))
    cpSync(DIR_FUENTE(), copia, { recursive: true })
    const antes = huellaFuente(copia)
    writeFileSync(join(copia, 'OcrWindows.cs'), readFileSync(join(copia, 'OcrWindows.cs'), 'utf8') + '\n// cambio\n')
    expect(huellaFuente(copia)).not.toBe(antes)
  })
})

const PS_IMAGEN = [
  'Add-Type -AssemblyName System.Drawing',
  '$b = New-Object System.Drawing.Bitmap 1100,170',
  '$g = [System.Drawing.Graphics]::FromImage($b)',
  '$g.Clear([System.Drawing.Color]::White)',
  "$g.TextRenderingHint = 'AntiAliasGridFit'",
  "$f = New-Object System.Drawing.Font('Segoe UI', 36)",
  '$g.DrawString($env:OCR_TEXTO, $f, [System.Drawing.Brushes]::Black, 20, 40)',
  '$b.Save($env:OCR_RUTA, [System.Drawing.Imaging.ImageFormat]::Png)',
].join('; ')

function imagenConTexto(texto: string): string {
  const ruta = join(mkdtempSync(join(tmpdir(), 'ocr-png-')), 'texto.png')
  execFileSync('powershell', ['-NoProfile', '-Command', PS_IMAGEN], { env: { ...process.env, OCR_TEXTO: texto, OCR_RUTA: ruta }, windowsHide: true })
  return ruta
}

describe.skipIf(process.platform !== 'win32')('OCR de Windows con el helper real', () => {
  const clientes: ClienteWindows[] = []
  const abrir = async () => { const c = new ClienteWindows(await asegurarBinario()); clientes.push(c); return c }
  afterAll(() => clientes.forEach(c => c.cerrar()))

  it('lee un texto conocido de una imagen PNG y da su caja y su centro', async () => {
    const c = await abrir()
    const r = await c.llamar('ocr_archivo', { ruta: imagenConTexto('Hola Levy factura 2026') }, 60_000)
    const todo = (r.textos as { texto: string }[]).map(t => t.texto).join(' ')
    expect(todo).toMatch(/Hola/i)
    expect(todo).toMatch(/Levy/i)
    expect(todo).toMatch(/2026/)
    const t = r.textos[0]
    expect(t.w).toBeGreaterThan(100)
    expect(t.centro[0]).toBe(t.x + Math.floor(t.w / 2))
    expect(t.y).toBeGreaterThan(20)
    expect(t.y + t.h).toBeLessThan(170)
  }, 240_000)

  it('conserva las tildes del español y filtra con `buscar`', async () => {
    const c = await abrir()
    const ruta = imagenConTexto('Reunión de mañana')
    const todo = ((await c.llamar('ocr_archivo', { ruta }, 60_000)).textos as { texto: string }[]).map(t => t.texto).join(' ')
    expect(todo).toMatch(/Reuni[oó]n/i)
    expect((await c.llamar('ocr_archivo', { ruta, buscar: 'zanahoria' }, 60_000)).textos).toEqual([])
  }, 240_000)

  it('una ruta que no existe falla con un mensaje que dice qué hacer', async () => {
    const c = await abrir()
    await expect(c.llamar('ocr_archivo', { ruta: 'C:\\no-existe\\x.png' }, 30_000)).rejects.toThrow(/falta `ruta`/)
  }, 240_000)
})

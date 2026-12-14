/**
 * Subir una imagen pegada, arrastrada o elegida con «/imagen» (7 dic 2026). El endpoint del núcleo la guarda junto al
 * .md y devuelve su ruta RELATIVA al archivo, que es la que va al markdown (`![nombre](ruta)`).
 */
export const esImagen = (f: File) => f.type.startsWith('image/')

export async function subirImagen(archivo: File, rutaDocumento: string): Promise<string> {
  const datos = await new Promise<string>((ok, mal) => {
    const lector = new FileReader()
    lector.onload = () => ok(String(lector.result))
    lector.onerror = () => mal(lector.error ?? new Error('No se pudo leer la imagen.'))
    lector.readAsDataURL(archivo)
  })
  const r = await fetch('/api/cabina/documento/imagen', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ruta: rutaDocumento, nombre: archivo.name, tipo: archivo.type, datos }) })
  const body = await r.json().catch(() => ({})) as { relativa?: string; error?: string }
  if (!r.ok || !body.relativa) throw new Error(body.error ?? `No se pudo subir la imagen (${r.status}).`)
  return body.relativa
}

/** El texto alternativo: el nombre del archivo sin extensión ni corchetes. */
export const altDe = (f: File) => (f.name || 'imagen').replace(/\.[a-z0-9]+$/i, '').replace(/[[\]]/g, '')


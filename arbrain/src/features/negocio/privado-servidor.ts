import { esEdicionCliente } from '@/lib/edicion'
import { leerDirectoDelDaemon } from '@/lib/modo-directo/servidor'

// Comprobar también en el servidor. Una lectura incierta no autoriza números.
export async function modoPrivado() {
  if (esEdicionCliente()) return false
  try {
    const { status, body } = await leerDirectoDelDaemon()
    return status === 200 && !body.sinDaemon && (body.estado as { prendido?: unknown })?.prendido === false
  } catch { return false }
}

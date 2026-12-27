/** Un paso por cada cuarto de velocidad. El inicio del lector normal sigue en 1×. */
export const VELOCIDADES = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3] as const
/** Índice más cercano. En empate gana la velocidad mayor. */
export function indiceDeVelocidad(rate: number): number {
  if (!Number.isFinite(rate)) return -1
  let mejor = 0
  for (let i = 1; i < VELOCIDADES.length; i++) {
    if (Math.abs(VELOCIDADES[i] - rate) <= Math.abs(VELOCIDADES[mejor] - rate)) mejor = i
  }
  return mejor
}

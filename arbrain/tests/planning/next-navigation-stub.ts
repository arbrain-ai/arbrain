// Banco aislado (30 nov 2026): el Día usa `useRouter` (useAbrirInterno) y fuera de Next no hay app router montado.
// Este sustituto navega con el navegador; solo lo usa tests/planning/vite.config.mts.
export const useRouter = () => ({ push: (u: string) => location.assign(u), replace: (u: string) => location.replace(u), back: () => history.back(), forward: () => history.forward(), refresh: () => {}, prefetch: () => {} })
export const usePathname = () => location.pathname
export const useSearchParams = () => new URLSearchParams(location.search)
export const useParams = () => ({})
export const redirect = (u: string) => location.assign(u)
export const notFound = () => { throw new Error('notFound') }

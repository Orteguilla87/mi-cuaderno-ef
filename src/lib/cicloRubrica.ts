/**
 * Ciclo efectivo de una rúbrica del banco y orden de los selectores.
 *
 * Puro: no toca la base. Lo usan el banco de rúbricas (filtro y etiqueta) y el
 * desplegable de rúbrica de las columnas del Cuaderno.
 *
 * De dónde sale el ciclo:
 * - La rúbrica en sí no guarda criterios del decreto: sus `CriterioRubrica`
 *   solo llevan el código SIN ciclo («2.2»). El vínculo de verdad es
 *   `FilaInstrumento.criterioId` (`EF.<ciclo>C.<CE>.<n>`) en cada columna que
 *   usa la rúbrica. Esos ids son los «criterios vinculados».
 * - Con criterios vinculados, el ciclo se DERIVA de sus ids y no se edita.
 *   Si salen varios ciclos, no se elige uno: se marca como incoherente.
 * - Sin ellos, vale el `ciclo` fijado a mano; ausente = «Sin ciclo».
 *   No se inventa nunca.
 */

import type { CarpetaRubrica, Rubrica } from '../db/types'
import { cursosDelCiclo, ordinalCiclo } from './ciclos'

export type Ciclo = 1 | 2 | 3
export const CICLOS: readonly Ciclo[] = [1, 2, 3]

/** Ciclo que lleva dentro un id de criterio de Primaria; `undefined` si no es uno. */
export function cicloDeCriterioId(id: string): Ciclo | undefined {
  const m = /^EF\.([123])C\./.exec(id)
  return m ? (Number(m[1]) as Ciclo) : undefined
}

export interface CicloRubrica {
  /** Ciclo efectivo. Ausente si es «Sin ciclo» o si es incoherente. */
  ciclo?: Ciclo
  /** `criterios`: derivado de ids vinculados (no editable). `manual`: fijado a mano. `ninguno`: sin ciclo. */
  origen: 'criterios' | 'manual' | 'ninguno'
  /** Ciclos distintos que aparecen en los criterios vinculados, en orden. */
  ciclosVinculados: Ciclo[]
  /** Criterios vinculados de más de un ciclo: aviso, sin bloquear nada. */
  incoherente: boolean
}

export function cicloEfectivo(
  rubrica: Pick<Rubrica, 'ciclo'>,
  criteriosVinculados: readonly string[],
): CicloRubrica {
  const vinculados = new Set<Ciclo>()
  for (const id of criteriosVinculados) {
    const c = cicloDeCriterioId(id)
    if (c !== undefined) vinculados.add(c)
  }
  const ciclosVinculados = CICLOS.filter((c) => vinculados.has(c))
  if (ciclosVinculados.length === 1)
    return { ciclo: ciclosVinculados[0], origen: 'criterios', ciclosVinculados, incoherente: false }
  if (ciclosVinculados.length > 1)
    return { origen: 'criterios', ciclosVinculados, incoherente: true }
  if (rubrica.ciclo !== undefined)
    return { ciclo: rubrica.ciclo, origen: 'manual', ciclosVinculados, incoherente: false }
  return { origen: 'ninguno', ciclosVinculados, incoherente: false }
}

/** «3º-4º». Texto, no solo color: es lo que se lee en el banco y en el selector. */
export function cursosDeCiclo(ciclo: Ciclo): string {
  const [a, b] = cursosDelCiclo(ciclo)
  return `${a}º-${b}º`
}

/** «2.º ciclo · 3º-4º». */
export function etiquetaCiclo(ciclo: Ciclo): string {
  return `${ordinalCiclo(ciclo)} ciclo · ${cursosDeCiclo(ciclo)}`
}

/** Etiqueta corta del ciclo efectivo para una tarjeta del banco. */
export function textoCicloRubrica(info: CicloRubrica): string {
  if (info.incoherente) return `Varios ciclos (${info.ciclosVinculados.map(cursosDeCiclo).join(' y ')})`
  return info.ciclo ? cursosDeCiclo(info.ciclo) : 'Sin ciclo'
}

// ——— Filtro del banco ———

export type FiltroCiclo = 'todos' | 'sin' | Ciclo
/** `todas`, `sin` (sin carpeta) o el id de una carpeta. */
export type FiltroCarpeta = 'todas' | 'sin' | string

/**
 * ¿Entra la rúbrica con este filtro de ciclo? Una incoherente entra en cada
 * uno de sus ciclos: ocultarla sería esconder justo la que hay que revisar.
 */
export function pasaFiltroCiclo(info: CicloRubrica, filtro: FiltroCiclo): boolean {
  if (filtro === 'todos') return true
  if (filtro === 'sin') return !info.incoherente && info.ciclo === undefined
  return info.incoherente ? info.ciclosVinculados.includes(filtro) : info.ciclo === filtro
}

export function pasaFiltroCarpeta(
  rubrica: Pick<Rubrica, 'carpetaId'>,
  filtro: FiltroCarpeta,
  carpetasExistentes: ReadonlySet<string>,
): boolean {
  // Una carpetaId que apunta a una carpeta que ya no existe cuenta como «Sin
  // carpeta»: es donde la ve el usuario.
  const carpeta =
    rubrica.carpetaId && carpetasExistentes.has(rubrica.carpetaId) ? rubrica.carpetaId : undefined
  if (filtro === 'todas') return true
  if (filtro === 'sin') return carpeta === undefined
  return carpeta === filtro
}

/** Normaliza para buscar: sin mayúsculas ni tildes. */
export function normalizarBusqueda(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('es')
    .trim()
}

/** Carpetas en el orden del banco: por `orden`, las que no lo tienen al final por nombre. */
export function ordenarCarpetas<T extends CarpetaRubrica>(carpetas: readonly T[]): T[] {
  return [...carpetas].sort((a, b) => {
    if (a.orden !== undefined && b.orden !== undefined && a.orden !== b.orden) return a.orden - b.orden
    if (a.orden === undefined && b.orden !== undefined) return 1
    if (b.orden === undefined && a.orden !== undefined) return -1
    return a.nombre.localeCompare(b.nombre, 'es')
  })
}

// ——— Desplegable del Cuaderno ———

export interface OpcionRubrica {
  rubrica: Rubrica
  carpeta?: string
}

export interface GrupoSelector {
  clave: string
  etiqueta: string
  opciones: OpcionRubrica[]
}

/**
 * Grupos del desplegable de rúbricas de una columna: primero el ciclo del
 * grupo, luego los demás ciclos (marcados «otro ciclo»), después las
 * incoherentes y al final «Sin ciclo». Dentro de cada grupo, por carpeta (en
 * su orden; sin carpeta al final) y por título. No se oculta ningún ciclo, y
 * los grupos vacíos no salen.
 *
 * Una incoherente va en su propio grupo y no repetida en cada ciclo: un
 * `<select>` con la misma opción dos veces confunde a un lector de pantalla.
 */
export function gruposSelectorRubricas(
  rubricas: readonly Rubrica[],
  ciclos: ReadonlyMap<string, CicloRubrica>,
  carpetas: readonly CarpetaRubrica[],
  cicloGrupo: Ciclo | undefined,
): GrupoSelector[] {
  const ordenadas = ordenarCarpetas(carpetas)
  const posCarpeta = new Map(ordenadas.map((c, i) => [c.id, i]))
  const nombreCarpeta = new Map(ordenadas.map((c) => [c.id, c.nombre]))

  const porClave = new Map<string, OpcionRubrica[]>()
  for (const r of rubricas) {
    const info = ciclos.get(r.id) ?? cicloEfectivo(r, [])
    const clave = info.incoherente ? 'varios' : info.ciclo ? `c${info.ciclo}` : 'sin'
    const carpeta = r.carpetaId ? nombreCarpeta.get(r.carpetaId) : undefined
    const lista = porClave.get(clave) ?? []
    lista.push({ rubrica: r, carpeta })
    porClave.set(clave, lista)
  }

  const orden = (o: OpcionRubrica) => {
    const p = o.rubrica.carpetaId !== undefined ? posCarpeta.get(o.rubrica.carpetaId) : undefined
    return p ?? Number.MAX_SAFE_INTEGER
  }
  const ordenar = (lista: OpcionRubrica[]) =>
    lista.sort((a, b) => orden(a) - orden(b) || a.rubrica.titulo.localeCompare(b.rubrica.titulo, 'es'))

  const ciclosOrden = cicloGrupo
    ? [cicloGrupo, ...CICLOS.filter((c) => c !== cicloGrupo)]
    : [...CICLOS]

  const grupos: GrupoSelector[] = []
  for (const c of ciclosOrden) {
    const lista = porClave.get(`c${c}`)
    if (!lista?.length) continue
    const marca = cicloGrupo === undefined ? '' : c === cicloGrupo ? ' (este grupo)' : ' (otro ciclo)'
    grupos.push({ clave: `c${c}`, etiqueta: etiquetaCiclo(c) + marca, opciones: ordenar(lista) })
  }
  const varios = porClave.get('varios')
  if (varios?.length)
    grupos.push({ clave: 'varios', etiqueta: 'Varios ciclos (revisar)', opciones: ordenar(varios) })
  const sin = porClave.get('sin')
  if (sin?.length) grupos.push({ clave: 'sin', etiqueta: 'Sin ciclo', opciones: ordenar(sin) })
  return grupos
}

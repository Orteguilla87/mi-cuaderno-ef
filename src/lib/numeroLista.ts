/**
 * Número de lista del alumnado (Bloque N).
 *
 * Cada ficha tiene su propio `numeroLista` DENTRO DE SU GRUPO: no se comparte
 * entre fichas hermanas vía `personaId` (el mismo niño puede ser el 3 en EF y
 * el 7 en Psicomotricidad). Ausencia real = `undefined`, nunca 0.
 *
 * Reglas:
 *  - Numeración inicial y «Renumerar»: orden alfabético por apellidos y luego
 *    nombre, collation española sin distinguir tildes ni mayúsculas.
 *  - Alta posterior: máximo del grupo + 1. Nunca se renumera a los demás.
 *  - Baja: no renumera; deja hueco.
 *  - Duplicados y huecos se AVISAN, no se bloquean.
 *
 * Todo puro: lo usan la migración v29 de `db.ts`, su espejo en `backup.ts` y
 * `db/numeroLista.ts`.
 */

export interface ConNumero {
  id: string
  nombre: string
  apellidos: string
  numeroLista?: number
}

const COLLATOR = new Intl.Collator('es', { sensitivity: 'base' })

/** Apellidos, luego nombre; tildes y mayúsculas no cuentan, la ñ va tras la n. */
export function compararPorApellidos(
  a: { nombre: string; apellidos: string },
  b: { nombre: string; apellidos: string },
): number {
  return COLLATOR.compare(a.apellidos, b.apellidos) || COLLATOR.compare(a.nombre, b.nombre)
}

const tieneNumero = (n: number | undefined): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n > 0

/** Máximo número de lista del grupo, o 0 si nadie lo tiene. */
export function maximoNumero(alumnos: readonly ConNumero[]): number {
  let max = 0
  for (const a of alumnos) if (tieneNumero(a.numeroLista) && a.numeroLista > max) max = a.numeroLista
  return max
}

/** Número para un alta posterior: máximo + 1. */
export function siguienteNumero(alumnos: readonly ConNumero[]): number {
  return maximoNumero(alumnos) + 1
}

/**
 * Números para quien NO tiene: por apellidos, a partir del máximo + 1 del
 * grupo. Si nadie tenía número, empieza en 1 (numeración inicial). Idempotente:
 * con todos numerados devuelve un mapa vacío.
 *
 * `alumnos` debe ser UN grupo; para varios, `numerosFaltantesPorGrupo`.
 */
export function numerosFaltantes(alumnos: readonly ConNumero[]): Map<string, number> {
  const sin = alumnos.filter((a) => !tieneNumero(a.numeroLista)).sort(compararPorApellidos)
  const res = new Map<string, number>()
  let n = maximoNumero(alumnos)
  for (const a of sin) res.set(a.id, ++n)
  return res
}

/** `numerosFaltantes` grupo a grupo, sobre una tabla entera. */
export function numerosFaltantesPorGrupo(
  alumnos: readonly (ConNumero & { grupoId: string })[],
): Map<string, number> {
  const porGrupo = new Map<string, (ConNumero & { grupoId: string })[]>()
  for (const a of alumnos) {
    const lista = porGrupo.get(a.grupoId)
    if (lista) lista.push(a)
    else porGrupo.set(a.grupoId, [a])
  }
  const res = new Map<string, number>()
  for (const lista of porGrupo.values())
    for (const [id, n] of numerosFaltantes(lista)) res.set(id, n)
  return res
}

/** Renumeración completa por apellidos: 1..n. */
export function renumeracionPorApellidos(alumnos: readonly ConNumero[]): Map<string, number> {
  const res = new Map<string, number>()
  ;[...alumnos].sort(compararPorApellidos).forEach((a, i) => res.set(a.id, i + 1))
  return res
}

/**
 * Orden de las vistas: por número; sin número, al final y alfabético. Empate
 * (número duplicado) → alfabético, para que el orden sea estable.
 */
export function ordenarPorLista<T extends ConNumero>(alumnos: readonly T[]): T[] {
  return [...alumnos].sort((a, b) => {
    const na = tieneNumero(a.numeroLista) ? a.numeroLista : Infinity
    const nb = tieneNumero(b.numeroLista) ? b.numeroLista : Infinity
    if (na !== nb) return na - nb
    return compararPorApellidos(a, b)
  })
}

export interface IncidenciasNumeracion {
  /** Números que llevan dos o más alumnos. */
  duplicados: number[]
  /** Números entre 1 y el máximo que no lleva nadie. */
  huecos: number[]
  /** Alumnos sin número. */
  sinNumero: number
}

export function incidenciasNumeracion(alumnos: readonly ConNumero[]): IncidenciasNumeracion {
  const cuenta = new Map<number, number>()
  let sinNumero = 0
  for (const a of alumnos) {
    if (!tieneNumero(a.numeroLista)) sinNumero++
    else cuenta.set(a.numeroLista, (cuenta.get(a.numeroLista) ?? 0) + 1)
  }
  const duplicados = [...cuenta].filter(([, c]) => c > 1).map(([n]) => n).sort((a, b) => a - b)
  const huecos: number[] = []
  const max = maximoNumero(alumnos)
  for (let n = 1; n <= max; n++) if (!cuenta.has(n)) huecos.push(n)
  return { duplicados, huecos, sinNumero }
}

/** Texto del aviso, o `null` si la numeración está limpia. */
export function textoIncidencias(i: IncidenciasNumeracion): string | null {
  const partes: string[] = []
  if (i.duplicados.length)
    partes.push(`${i.duplicados.length === 1 ? 'Número repetido' : 'Números repetidos'}: ${i.duplicados.join(', ')}`)
  if (i.huecos.length)
    partes.push(`${i.huecos.length === 1 ? 'Hueco' : 'Huecos'}: ${i.huecos.join(', ')}`)
  if (i.sinNumero) partes.push(`${i.sinNumero} sin número`)
  return partes.length ? partes.join(' · ') : null
}

/** Valor del campo de edición → número válido o `undefined` (vacío). */
export function parsearNumeroLista(texto: string): number | undefined | null {
  const t = texto.trim()
  if (t === '') return undefined
  if (!/^\d+$/.test(t)) return null
  const n = Number(t)
  return n > 0 && n <= 999 ? n : null
}

import { normalizarBusqueda, ordenarCarpetas } from '../lib/cicloRubrica'
import { db, nuevoId } from './db'
import type { CarpetaRubrica, Rubrica } from './types'

/**
 * Carpetas del banco de rúbricas y ciclo manual de cada rúbrica.
 *
 * Pura organización: nada del cálculo de notas mira `carpetaId` ni `ciclo`.
 * Por eso eliminar una carpeta NUNCA borra rúbricas: las deja «Sin carpeta»,
 * y se puede deshacer. Un nombre repetido se avisa pero no se impide.
 */

export async function listarCarpetasRubrica(): Promise<CarpetaRubrica[]> {
  return ordenarCarpetas(await db.carpetasRubrica.toArray())
}

/** ¿Hay ya otra carpeta con ese nombre (sin mayúsculas ni tildes)? */
export async function nombreRepetido(nombre: string, excepto?: string): Promise<boolean> {
  const n = normalizarBusqueda(nombre)
  return (await db.carpetasRubrica.toArray()).some(
    (c) => c.id !== excepto && normalizarBusqueda(c.nombre) === n,
  )
}

function limpiar(nombre: string): string {
  const limpio = nombre.trim()
  if (!limpio) throw new Error('Ponle un nombre a la carpeta')
  return limpio
}

export async function crearCarpetaRubrica(
  nombre: string,
): Promise<{ id: string; repetido: boolean; deshacer: () => Promise<void> }> {
  const limpio = limpiar(nombre)
  const repetido = await nombreRepetido(limpio)
  const id = nuevoId()
  await db.transaction('rw', db.carpetasRubrica, async () => {
    const ordenes = (await db.carpetasRubrica.toArray()).map((c) => c.orden ?? -1)
    await db.carpetasRubrica.add({ id, nombre: limpio, orden: Math.max(-1, ...ordenes) + 1 })
  })
  return { id, repetido, deshacer: async () => void (await db.carpetasRubrica.delete(id)) }
}

export async function renombrarCarpetaRubrica(
  id: string,
  nombre: string,
): Promise<{ repetido: boolean; deshacer: () => Promise<void> }> {
  const carpeta = await db.carpetasRubrica.get(id)
  if (!carpeta) throw new Error('La carpeta ya no existe')
  const limpio = limpiar(nombre)
  const repetido = await nombreRepetido(limpio, id)
  await db.carpetasRubrica.update(id, { nombre: limpio })
  return {
    repetido,
    deshacer: async () => void (await db.carpetasRubrica.update(id, { nombre: carpeta.nombre })),
  }
}

/** Cuántas rúbricas quedarían «Sin carpeta» al eliminarla: la previa del borrado. */
export async function rubricasEnCarpeta(id: string): Promise<Rubrica[]> {
  return (await db.rubricas.toArray()).filter((r) => r.carpetaId === id)
}

/**
 * Quita la carpeta. Sus rúbricas se quedan, sin carpeta. El deshacer devuelve
 * la carpeta tal cual (mismo id, nombre y orden) y vuelve a meter EXACTAMENTE
 * las rúbricas que tenía, ni una más: si después se movió otra a «Sin
 * carpeta», no se la lleva.
 */
export async function eliminarCarpetaRubrica(id: string): Promise<{
  rubricas: number
  deshacer: () => Promise<void>
}> {
  const carpeta = await db.carpetasRubrica.get(id)
  if (!carpeta) throw new Error('La carpeta ya no existe')
  let dentro: string[] = []
  await db.transaction('rw', [db.carpetasRubrica, db.rubricas], async () => {
    dentro = (await db.rubricas.toArray()).filter((r) => r.carpetaId === id).map((r) => r.id)
    for (const rid of dentro) await db.rubricas.update(rid, { carpetaId: undefined })
    await db.carpetasRubrica.delete(id)
  })
  return {
    rubricas: dentro.length,
    deshacer: async () => {
      await db.transaction('rw', [db.carpetasRubrica, db.rubricas], async () => {
        await db.carpetasRubrica.put(carpeta)
        for (const rid of dentro) await db.rubricas.update(rid, { carpetaId: id })
      })
    },
  }
}

/** Sube o baja una carpeta una posición. `null` si ya está en el borde. */
export async function moverCarpetaRubrica(
  id: string,
  delta: 1 | -1,
): Promise<(() => Promise<void>) | null> {
  const lista = await listarCarpetasRubrica()
  const i = lista.findIndex((c) => c.id === id)
  if (i < 0) throw new Error('La carpeta ya no existe')
  const j = i + delta
  if (j < 0 || j >= lista.length) return null
  const previos = new Map(lista.map((c) => [c.id, c.orden]))
  const movida = [...lista]
  ;[movida[i], movida[j]] = [movida[j], movida[i]]
  await db.transaction('rw', db.carpetasRubrica, async () => {
    for (const [k, c] of movida.entries()) await db.carpetasRubrica.update(c.id, { orden: k })
  })
  return async () => {
    await db.transaction('rw', db.carpetasRubrica, async () => {
      for (const [cid, orden] of previos) await db.carpetasRubrica.update(cid, { orden })
    })
  }
}

/**
 * Mete varias rúbricas en una carpeta, o las saca con `null`. El deshacer
 * devuelve a cada una a SU carpeta de antes, que no tenía por qué ser la misma.
 */
export async function moverRubricasACarpeta(
  ids: readonly string[],
  carpetaId: string | null,
): Promise<() => Promise<void>> {
  const previas = new Map<string, string | undefined>()
  await db.transaction('rw', [db.carpetasRubrica, db.rubricas], async () => {
    if (carpetaId !== null && !(await db.carpetasRubrica.get(carpetaId)))
      throw new Error('La carpeta ya no existe')
    for (const id of ids) {
      const r = await db.rubricas.get(id)
      if (!r) continue
      previas.set(id, r.carpetaId)
      await db.rubricas.update(id, { carpetaId: carpetaId ?? undefined })
    }
  })
  return async () => {
    await db.transaction('rw', db.rubricas, async () => {
      for (const [id, previa] of previas) await db.rubricas.update(id, { carpetaId: previa })
    })
  }
}

/** Fija (o quita, con `undefined`) el ciclo manual de una rúbrica. */
export async function fijarCicloRubrica(
  id: string,
  ciclo: 1 | 2 | 3 | undefined,
): Promise<() => Promise<void>> {
  const r = await db.rubricas.get(id)
  if (!r) throw new Error('La rúbrica ya no existe')
  const previo = r.ciclo
  await db.rubricas.update(id, { ciclo })
  return async () => void (await db.rubricas.update(id, { ciclo: previo }))
}

/**
 * Ids de criterio del decreto vinculados a cada rúbrica: los de las filas de
 * las columnas que la usan. Son el único sitio donde la rúbrica toca el
 * decreto con ciclo; `CriterioRubrica.codigo` no lo lleva.
 */
export async function criteriosVinculadosPorRubrica(): Promise<Map<string, string[]>> {
  return db.transaction('r', [db.columnas, db.filas], async () => {
    const rubricaDeColumna = new Map<string, string>()
    for (const c of await db.columnas.toArray())
      if (c.tipo === 'rubrica' && c.rubricaId) rubricaDeColumna.set(c.id, c.rubricaId)
    const mapa = new Map<string, string[]>()
    if (rubricaDeColumna.size === 0) return mapa
    const filas = await db.filas.where('columnaId').anyOf([...rubricaDeColumna.keys()]).toArray()
    for (const f of filas) {
      if (!f.criterioId) continue
      const rid = rubricaDeColumna.get(f.columnaId)!
      const lista = mapa.get(rid) ?? []
      if (!lista.includes(f.criterioId)) lista.push(f.criterioId)
      mapa.set(rid, lista)
    }
    return mapa
  })
}

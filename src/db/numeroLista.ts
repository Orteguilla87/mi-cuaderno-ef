import { db } from './db'
import type { Alumno } from './types'
import {
  compararPorApellidos,
  maximoNumero,
  ordenarPorLista,
  renumeracionPorApellidos,
} from '../lib/numeroLista'

/**
 * Escritura del número de lista (Bloque N). La lógica está en
 * `lib/numeroLista.ts`; aquí solo se lee y escribe Dexie.
 */

/**
 * Da de alta alumnado nuevo en un grupo, numerado. Si el grupo no tenía a
 * nadie numerado (grupo nuevo o vacío), la numeración inicial es por
 * apellidos; si no, los nuevos van detrás del máximo, también por apellidos
 * entre ellos. Nunca toca el número de los que ya estaban.
 */
export async function darDeAltaNumerados(grupoId: string, nuevos: Alumno[]): Promise<Alumno[]> {
  let numerados: Alumno[] = []
  await db.transaction('rw', [db.alumnos], async () => {
    const existentes = await db.alumnos.where('grupoId').equals(grupoId).toArray()
    const base = maximoNumero(existentes)
    numerados = [...nuevos]
      .sort(compararPorApellidos)
      .map((a, i) => ({ ...a, numeroLista: base + i + 1 }))
    await db.alumnos.bulkAdd(numerados)
  })
  return numerados
}

/** Fija (o quita, con `undefined`) el número de una ficha. Devuelve el anterior. */
export async function fijarNumeroLista(
  alumnoId: string,
  numero: number | undefined,
): Promise<number | undefined> {
  let previo: number | undefined
  await db.transaction('rw', [db.alumnos], async () => {
    const a = await db.alumnos.get(alumnoId)
    if (!a) return
    previo = a.numeroLista
    await escribirNumero(alumnoId, numero)
  })
  return previo
}

/** `undefined` BORRA el campo: ausencia real, nunca 0 ni null. */
async function escribirNumero(alumnoId: string, numero: number | undefined): Promise<void> {
  await db.alumnos
    .where('id')
    .equals(alumnoId)
    .modify((a) => {
      if (numero === undefined) delete a.numeroLista
      else a.numeroLista = numero
    })
}

// ——————————————————————— renumerar por apellidos ———————————————————————

export interface CambioNumero {
  alumnoId: string
  nombre: string
  apellidos: string
  actual: number | undefined
  nuevo: number
}

/** Vista previa: número actual → nuevo, del alumnado activo, en el orden nuevo. */
export async function previsualizarRenumeracion(grupoId: string): Promise<CambioNumero[]> {
  const activos = (await db.alumnos.where('grupoId').equals(grupoId).toArray()).filter((a) => a.activo)
  const nuevos = renumeracionPorApellidos(activos)
  return activos
    .map((a) => ({
      alumnoId: a.id,
      nombre: a.nombre,
      apellidos: a.apellidos,
      actual: a.numeroLista,
      nuevo: nuevos.get(a.id)!,
    }))
    .sort((x, y) => x.nuevo - y.nuevo)
}

/**
 * Foto para deshacer: el número EXACTO de cada ficha tocada antes de
 * renumerar (`undefined` = no tenía). Se guarda en `localStorage` y no en
 * Dexie: es historial de este dispositivo, no debe viajar en la copia.
 */
export interface FotoRenumeracion {
  grupoId: string
  creado: string
  antes: { alumnoId: string; numero?: number }[]
}

export async function renumerarGrupo(grupoId: string): Promise<FotoRenumeracion> {
  const foto: FotoRenumeracion = { grupoId, creado: new Date().toISOString(), antes: [] }
  await db.transaction('rw', [db.alumnos], async () => {
    const activos = (await db.alumnos.where('grupoId').equals(grupoId).toArray()).filter((a) => a.activo)
    const nuevos = renumeracionPorApellidos(activos)
    for (const a of activos) {
      foto.antes.push(a.numeroLista === undefined ? { alumnoId: a.id } : { alumnoId: a.id, numero: a.numeroLista })
      await escribirNumero(a.id, nuevos.get(a.id))
    }
  })
  guardarFoto(foto)
  return foto
}

/** Repone exactamente los números de la foto y la descarta. */
export async function deshacerRenumeracion(foto: FotoRenumeracion): Promise<void> {
  await db.transaction('rw', [db.alumnos], async () => {
    for (const { alumnoId, numero } of foto.antes) await escribirNumero(alumnoId, numero)
  })
  descartarFoto(foto.grupoId)
}

/** Cuánto tiempo sigue ofreciéndose «Deshacer renumeración» en el grupo. */
export const VIGENCIA_DESHACER_MS = 24 * 60 * 60 * 1000

const clave = (grupoId: string) => `cuaderno-ef:renumeracion:${grupoId}`

function guardarFoto(foto: FotoRenumeracion): void {
  try {
    localStorage.setItem(clave(foto.grupoId), JSON.stringify(foto))
  } catch {
    /* sin almacenamiento: queda el deshacer del aviso */
  }
}

export function descartarFoto(grupoId: string): void {
  try {
    localStorage.removeItem(clave(grupoId))
  } catch {
    /* nada */
  }
}

export function leerFoto(grupoId: string, ahora = Date.now()): FotoRenumeracion | null {
  try {
    const crudo = localStorage.getItem(clave(grupoId))
    if (!crudo) return null
    const foto = JSON.parse(crudo) as FotoRenumeracion
    if (ahora - Date.parse(foto.creado) > VIGENCIA_DESHACER_MS) {
      descartarFoto(grupoId)
      return null
    }
    return foto
  } catch {
    return null
  }
}

/** Alumnado activo del grupo en orden de lista (las vistas lo usan). */
export async function alumnadoEnOrdenDeLista(grupoId: string): Promise<Alumno[]> {
  return ordenarPorLista(
    (await db.alumnos.where('grupoId').equals(grupoId).toArray()).filter((a) => a.activo),
  )
}

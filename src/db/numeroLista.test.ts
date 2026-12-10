import { beforeEach, describe, expect, it, vi } from 'vitest'

// Entorno `node`: sin `localStorage`, la foto de «Deshacer renumeración» no se
// guardaría y el test no comprobaría nada (mismo apaño que sincro.test.ts).
vi.hoisted(() => {
  const almacen = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => almacen.get(k) ?? null,
    setItem: (k: string, v: string) => void almacen.set(k, String(v)),
    removeItem: (k: string) => void almacen.delete(k),
    clear: () => almacen.clear(),
    key: (i: number) => [...almacen.keys()][i] ?? null,
    get length() {
      return almacen.size
    },
  } as Storage
})
import { migrarTablas } from './backup'
import { db } from './db'
import {
  darDeAltaNumerados,
  deshacerRenumeracion,
  fijarNumeroLista,
  leerFoto,
  previsualizarRenumeracion,
  renumerarGrupo,
} from './numeroLista'
import type { Alumno } from './types'
import { incidenciasNumeracion } from '../lib/numeroLista'

const alumno = (id: string, apellidos: string, extra: Partial<Alumno> = {}): Alumno => ({
  id,
  grupoId: 'g',
  nombre: 'N',
  apellidos,
  alias: 'N',
  activo: true,
  ...extra,
})

beforeEach(async () => {
  await db.alumnos.clear()
  localStorage.clear()
})

describe('número de lista en Dexie', () => {
  it('grupo nuevo: numeración inicial por apellidos', async () => {
    await darDeAltaNumerados('g', [alumno('c', 'Ceta'), alumno('a', 'Álvarez'), alumno('b', 'Beta')])
    const t = await db.alumnos.toArray()
    expect(Object.fromEntries(t.map((a) => [a.id, a.numeroLista]))).toEqual({ a: 1, b: 2, c: 3 })
  })

  it('alta posterior = máximo + 1, sin renumerar a nadie (la baja deja hueco)', async () => {
    await db.alumnos.bulkAdd([
      alumno('a', 'Zeta', { numeroLista: 1 }),
      alumno('b', 'Beta', { numeroLista: 2, activo: false }),
    ])
    const [nuevo] = await darDeAltaNumerados('g', [alumno('n', 'Aaron')])
    expect(nuevo.numeroLista).toBe(3)
    expect((await db.alumnos.get('a'))!.numeroLista).toBe(1)
  })

  it('número duplicado: se guarda y se avisa', async () => {
    await darDeAltaNumerados('g', [alumno('a', 'Alfa'), alumno('b', 'Beta')])
    await fijarNumeroLista('b', 1)
    const activos = await db.alumnos.toArray()
    expect(incidenciasNumeracion(activos).duplicados).toEqual([1])
  })

  it('quitar el número borra el campo: ausencia real, nunca 0', async () => {
    await darDeAltaNumerados('g', [alumno('a', 'Alfa')])
    const previo = await fijarNumeroLista('a', undefined)
    expect(previo).toBe(1)
    expect('numeroLista' in (await db.alumnos.get('a'))!).toBe(false)
  })

  it('renumerar y deshacer restaura exacto (también la ausencia)', async () => {
    await db.alumnos.bulkAdd([
      alumno('c', 'Ceta', { numeroLista: 1 }),
      alumno('a', 'Alfa', { numeroLista: 7 }),
      alumno('b', 'Beta'),
      alumno('d', 'Delta', { numeroLista: 7 }),
      alumno('baja', 'Aaa', { numeroLista: 2, activo: false }),
    ])
    const antes = await db.alumnos.toArray()

    const previa = await previsualizarRenumeracion('g')
    expect(previa.map((c) => [c.alumnoId, c.actual, c.nuevo])).toEqual([
      ['a', 7, 1],
      ['b', undefined, 2],
      ['c', 1, 3],
      ['d', 7, 4],
    ])

    const foto = await renumerarGrupo('g')
    expect((await db.alumnos.get('b'))!.numeroLista).toBe(2)
    // La baja no se toca.
    expect((await db.alumnos.get('baja'))!.numeroLista).toBe(2)
    // La foto sigue disponible un rato después (localStorage).
    expect(leerFoto('g')).not.toBeNull()
    expect(leerFoto('g', Date.now() + 25 * 60 * 60 * 1000)).toBeNull()

    await deshacerRenumeracion(foto)
    const despues = await db.alumnos.toArray()
    const porId = (l: Alumno[]) => [...l].sort((x, y) => x.id.localeCompare(y.id))
    expect(porId(despues)).toEqual(porId(antes))
    expect('numeroLista' in (await db.alumnos.get('b'))!).toBe(false)
  })

  it('restaurar una copia anterior a v29 la numera; una v29 se conserva tal cual', () => {
    const vieja = { alumnos: [alumno('b', 'Beta'), alumno('a', 'Alfa')] }
    const migrada = migrarTablas(structuredClone(vieja), 28)
    expect((migrada.alumnos as Alumno[]).map((a) => a.numeroLista)).toEqual([2, 1])

    const actual = { alumnos: [alumno('a', 'Alfa', { numeroLista: 9 })] }
    expect((migrarTablas(structuredClone(actual), 29).alumnos as Alumno[])[0].numeroLista).toBe(9)
  })
})

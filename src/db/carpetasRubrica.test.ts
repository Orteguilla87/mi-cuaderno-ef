import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import {
  crearCarpetaRubrica,
  criteriosVinculadosPorRubrica,
  eliminarCarpetaRubrica,
  fijarCicloRubrica,
  listarCarpetasRubrica,
  moverCarpetaRubrica,
  moverRubricasACarpeta,
  renombrarCarpetaRubrica,
} from './carpetasRubrica'
import { db } from './db'
import type { Rubrica } from './types'

afterEach(async () => {
  await db.delete()
  await db.open()
})

const rubrica = async (id: string, extra: Partial<Rubrica> = {}) => {
  await db.rubricas.add({ id, titulo: id, niveles: [], criterios: [], ...extra })
}

describe('carpetas del banco de rúbricas', () => {
  it('se crean en orden; un nombre repetido avisa pero no bloquea', async () => {
    const a = await crearCarpetaRubrica('Salto')
    const b = await crearCarpetaRubrica('  SALTO ')
    expect(a.repetido).toBe(false)
    expect(b.repetido).toBe(true)
    expect((await listarCarpetasRubrica()).map((c) => c.id)).toEqual([a.id, b.id])
    await expect(crearCarpetaRubrica('   ')).rejects.toThrow()
    const r = await renombrarCarpetaRubrica(b.id, 'Lanzamientos')
    expect(r.repetido).toBe(false)
    await r.deshacer()
    expect((await db.carpetasRubrica.get(b.id))?.nombre).toBe('SALTO')
  })

  it('reordenar se deshace', async () => {
    const a = await crearCarpetaRubrica('A')
    const b = await crearCarpetaRubrica('B')
    const deshacer = await moverCarpetaRubrica(b.id, -1)
    expect((await listarCarpetasRubrica()).map((c) => c.id)).toEqual([b.id, a.id])
    expect(await moverCarpetaRubrica(b.id, -1)).toBeNull()
    await deshacer!()
    expect((await listarCarpetasRubrica()).map((c) => c.id)).toEqual([a.id, b.id])
  })

  it('eliminar carpeta conserva sus rúbricas y deshacer restaura exacto', async () => {
    const k = await crearCarpetaRubrica('Atletismo')
    const otra = await crearCarpetaRubrica('Otra')
    await rubrica('r1', { carpetaId: k.id, ciclo: 2 })
    await rubrica('r2', { carpetaId: k.id })
    await rubrica('r3', { carpetaId: otra.id })
    await rubrica('r4')
    const antes = await db.rubricas.toArray()
    const carpetaAntes = await db.carpetasRubrica.get(k.id)

    const { rubricas, deshacer } = await eliminarCarpetaRubrica(k.id)
    expect(rubricas).toBe(2)
    expect(await db.carpetasRubrica.get(k.id)).toBeUndefined()
    expect(await db.rubricas.count()).toBe(4)
    const r1 = await db.rubricas.get('r1')
    expect(r1?.carpetaId).toBeUndefined()
    expect('carpetaId' in r1!).toBe(false) // ausencia real, ni "" ni null
    expect(r1?.ciclo).toBe(2)
    expect((await db.rubricas.get('r3'))?.carpetaId).toBe(otra.id)

    await deshacer()
    expect(await db.carpetasRubrica.get(k.id)).toEqual(carpetaAntes)
    const despues = await db.rubricas.toArray()
    const porId = (l: Rubrica[]) => [...l].sort((a, b) => a.id.localeCompare(b.id))
    expect(porId(despues)).toEqual(porId(antes))
  })

  it('mover varias a una carpeta y deshacer devuelve cada una a la suya', async () => {
    const a = await crearCarpetaRubrica('A')
    const b = await crearCarpetaRubrica('B')
    await rubrica('r1', { carpetaId: a.id })
    await rubrica('r2')
    const deshacer = await moverRubricasACarpeta(['r1', 'r2'], b.id)
    expect((await db.rubricas.get('r1'))?.carpetaId).toBe(b.id)
    expect((await db.rubricas.get('r2'))?.carpetaId).toBe(b.id)
    await deshacer()
    expect((await db.rubricas.get('r1'))?.carpetaId).toBe(a.id)
    expect((await db.rubricas.get('r2'))?.carpetaId).toBeUndefined()
    await expect(moverRubricasACarpeta(['r1'], 'no-existe')).rejects.toThrow()
  })

  it('ciclo manual: se fija, se quita con undefined y se deshace', async () => {
    await rubrica('r1')
    const deshacer = await fijarCicloRubrica('r1', 3)
    expect((await db.rubricas.get('r1'))?.ciclo).toBe(3)
    await deshacer()
    expect('ciclo' in (await db.rubricas.get('r1'))!).toBe(false)
  })
})

describe('criterios vinculados', () => {
  it('salen de las filas de las columnas de rúbrica', async () => {
    await rubrica('r1')
    await db.columnas.bulkAdd([
      { id: 'c1', tipo: 'rubrica', rubricaId: 'r1' },
      { id: 'c2', tipo: 'numero' },
    ] as never[])
    await db.filas.bulkAdd([
      { id: 'f1', columnaId: 'c1', orden: 0, descriptor: '', criterioId: 'EF.2C.2.2', pesoFila: null },
      { id: 'f2', columnaId: 'c1', orden: 1, descriptor: '', criterioId: null, pesoFila: null },
      { id: 'f3', columnaId: 'c2', orden: 0, descriptor: '', criterioId: 'EF.3C.1.1', pesoFila: null },
    ])
    const mapa = await criteriosVinculadosPorRubrica()
    expect(mapa.get('r1')).toEqual(['EF.2C.2.2'])
    expect(mapa.size).toBe(1)
  })
})

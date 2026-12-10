import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'

/**
 * Migración v28 → v29 (Bloque N): backfill de `Alumno.numeroLista` por
 * apellidos, grupo a grupo, solo para quien no tiene número. Fichero propio
 * porque abre la base antes que nadie (ver migracionV24.test.ts).
 */
const ESQUEMA_V28 = {
  grupos: 'id, cursoEscolarId, etapa, nivel, orden',
  alumnos: 'id, grupoId, apellidos, activo, [grupoId+activo], *etiquetas, personaId',
}

describe('migración v28 → v29 sobre una base con datos', () => {
  it('numera por apellidos sin tocar a quien ya tiene número', async () => {
    const vieja = new Dexie('cuaderno-ef')
    vieja.version(28).stores(ESQUEMA_V28)
    await vieja.open()
    const a = (id: string, grupoId: string, apellidos: string, extra: object = {}) => ({
      id,
      grupoId,
      nombre: 'N',
      apellidos,
      alias: 'N',
      activo: true,
      ...extra,
    })
    await vieja.table('alumnos').bulkPut([
      a('z', 'g1', 'Zapata'),
      a('n', 'g1', 'Núñez'),
      a('al', 'g1', 'Álvarez'),
      a('baja', 'g1', 'Bueno', { activo: false }),
      a('otro', 'g2', 'Ruiz'),
      a('fijo', 'g3', 'Abad', { numeroLista: 4 }),
      a('nuevo', 'g3', 'Aaron'),
    ])
    vieja.close()

    const { db, ESQUEMA_ACTUAL } = await import('./db')
    await db.open()
    expect(ESQUEMA_ACTUAL).toBeGreaterThanOrEqual(29)
    const num = async (id: string) => (await db.alumnos.get(id))!.numeroLista

    expect(await num('al')).toBe(1)
    expect(await num('baja')).toBe(2)
    expect(await num('n')).toBe(3)
    expect(await num('z')).toBe(4)
    expect(await num('otro')).toBe(1)
    // Quien ya tenía número lo conserva; el resto va detrás del máximo.
    expect(await num('fijo')).toBe(4)
    expect(await num('nuevo')).toBe(5)

    db.close()
  })
})

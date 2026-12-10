import { useLiveQuery } from 'dexie-react-hooks'
import { criteriosVinculadosPorRubrica } from '../db/carpetasRubrica'
import { db } from '../db/db'
import { cicloEfectivo, type CicloRubrica } from './cicloRubrica'

/**
 * Ciclo efectivo de cada rúbrica del banco, en vivo: cambia al vincular un
 * criterio en una columna, al fijar el ciclo a mano o al restaurar una copia.
 * `undefined` mientras carga.
 */
export function useCiclosRubricas(): Map<string, CicloRubrica> | undefined {
  return useLiveQuery(async () => {
    const [rubricas, vinculados] = await Promise.all([
      db.rubricas.toArray(),
      criteriosVinculadosPorRubrica(),
    ])
    return new Map(rubricas.map((r) => [r.id, cicloEfectivo(r, vinculados.get(r.id) ?? [])]))
  }, [])
}

import { describe, expect, it } from 'vitest'
import {
  incidenciasNumeracion,
  numerosFaltantes,
  numerosFaltantesPorGrupo,
  ordenarPorLista,
  parsearNumeroLista,
  renumeracionPorApellidos,
  siguienteNumero,
  textoIncidencias,
} from './numeroLista'

const al = (id: string, apellidos: string, nombre = 'X', numeroLista?: number) => ({
  id,
  apellidos,
  nombre,
  ...(numeroLista === undefined ? {} : { numeroLista }),
})

describe('numeración por apellidos', () => {
  it('ordena con tildes, ñ y apellidos compuestos (collation española)', () => {
    const grupo = [
      al('nunez', 'Núñez Pérez'),
      al('nuno', 'Nuño Gil'),
      al('alvarez', 'Álvarez Ruiz'),
      al('delaFuente', 'de la Fuente Sanz'),
      al('abad', 'Abad Martín'),
      al('nunez2', 'Núñez Pérez', 'Ana'),
      al('nava', 'Nava Ortiz'),
      al('garciaL', 'García-López Ruiz'),
      al('garcia', 'García López'),
    ]
    const n = numerosFaltantes(grupo)
    const orden = [...n].sort((a, b) => a[1] - b[1]).map(([id]) => id)
    // Á como A; «de la» como d; compuesto con guion tras el de espacio;
    // ñ después de n; mismo apellido → por nombre (Ana antes que X).
    expect(orden).toEqual([
      'abad',
      'alvarez',
      'delaFuente',
      'garcia',
      'garciaL',
      'nava',
      'nunez2',
      'nunez',
      'nuno',
    ])
    expect([...n.values()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('la ñ va tras la n y antes de la o', () => {
    const n = numerosFaltantes([al('o', 'Oca'), al('ny', 'Ñu'), al('n', 'Nzz')])
    expect(n.get('n')).toBe(1)
    expect(n.get('ny')).toBe(2)
    expect(n.get('o')).toBe(3)
  })

  it('backfill idempotente: una segunda pasada no cambia nada', () => {
    const grupo = [al('b', 'Beta'), al('a', 'Alfa'), al('c', 'Gamma')]
    const primera = numerosFaltantes(grupo)
    const aplicados = grupo.map((a) => ({ ...a, numeroLista: primera.get(a.id) }))
    expect(numerosFaltantes(aplicados).size).toBe(0)
  })

  it('solo numera a quien no tiene, detrás del máximo, sin tocar a nadie', () => {
    const grupo = [al('a', 'Alfa', 'X', 7), al('z', 'Zeta', 'X', 2), al('b', 'Beta'), al('c', 'Ceta')]
    const n = numerosFaltantes(grupo)
    expect([...n]).toEqual([
      ['b', 8],
      ['c', 9],
    ])
  })

  it('por grupo: cada grupo numera desde 1', () => {
    const n = numerosFaltantesPorGrupo([
      { ...al('a', 'Alfa'), grupoId: 'g1' },
      { ...al('b', 'Beta'), grupoId: 'g2' },
      { ...al('c', 'Ceta'), grupoId: 'g1' },
    ])
    expect(n.get('a')).toBe(1)
    expect(n.get('c')).toBe(2)
    expect(n.get('b')).toBe(1)
  })

  it('alta posterior = máximo + 1 (con huecos no se rellena)', () => {
    expect(siguienteNumero([al('a', 'A', 'X', 1), al('b', 'B', 'X', 5)])).toBe(6)
    expect(siguienteNumero([])).toBe(1)
  })

  it('renumerar: 1..n por apellidos', () => {
    const r = renumeracionPorApellidos([al('c', 'Ceta', 'X', 1), al('a', 'Alfa', 'X', 9), al('b', 'Beta')])
    expect(Object.fromEntries(r)).toEqual({ a: 1, b: 2, c: 3 })
  })
})

describe('orden de las vistas', () => {
  it('por número; sin número al final y alfabético; empates alfabéticos', () => {
    const lista = ordenarPorLista([
      al('sinB', 'Beta'),
      al('tres', 'Zeta', 'X', 3),
      al('sinA', 'Alfa'),
      al('unoB', 'Bravo', 'X', 1),
      al('unoA', 'Alba', 'X', 1),
    ])
    expect(lista.map((a) => a.id)).toEqual(['unoA', 'unoB', 'tres', 'sinA', 'sinB'])
  })
})

describe('avisos de duplicado y hueco', () => {
  it('detecta duplicados, huecos y fichas sin número', () => {
    const i = incidenciasNumeracion([
      al('a', 'A', 'X', 1),
      al('b', 'B', 'X', 3),
      al('c', 'C', 'X', 3),
      al('d', 'D'),
    ])
    expect(i).toEqual({ duplicados: [3], huecos: [2], sinNumero: 1 })
    expect(textoIncidencias(i)).toBe('Número repetido: 3 · Hueco: 2 · 1 sin número')
  })

  it('numeración limpia → sin aviso', () => {
    expect(textoIncidencias(incidenciasNumeracion([al('a', 'A', 'X', 1), al('b', 'B', 'X', 2)]))).toBeNull()
  })

  it('el campo: vacío = sin número (nunca 0); 0 o texto, inválido', () => {
    expect(parsearNumeroLista('')).toBeUndefined()
    expect(parsearNumeroLista(' 12 ')).toBe(12)
    expect(parsearNumeroLista('0')).toBeNull()
    expect(parsearNumeroLista('3a')).toBeNull()
  })
})

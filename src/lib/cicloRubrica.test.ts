import { describe, expect, it } from 'vitest'
import type { CarpetaRubrica, Rubrica } from '../db/types'
import {
  cicloDeCriterioId,
  cicloEfectivo,
  gruposSelectorRubricas,
  pasaFiltroCarpeta,
  pasaFiltroCiclo,
  textoCicloRubrica,
  type CicloRubrica,
} from './cicloRubrica'

const rub = (id: string, titulo: string, extra: Partial<Rubrica> = {}): Rubrica => ({
  id,
  titulo,
  niveles: [],
  criterios: [],
  ...extra,
})

describe('ciclo de una rúbrica', () => {
  it('lee el ciclo de un id de criterio y rechaza lo que no lo es', () => {
    expect(cicloDeCriterioId('EF.1C.2.2')).toBe(1)
    expect(cicloDeCriterioId('EF.3C.1.1')).toBe(3)
    expect(cicloDeCriterioId('2.2')).toBeUndefined()
    expect(cicloDeCriterioId('EF.4C.1.1')).toBeUndefined()
  })

  it.each([
    ['EF.1C.1.1', 1],
    ['EF.2C.3.2', 2],
    ['EF.3C.5.1', 3],
  ] as const)('deriva %s → ciclo %i, aunque haya uno manual distinto', (id, ciclo) => {
    const info = cicloEfectivo({ ciclo: ciclo === 1 ? 3 : 1 }, [id, id])
    expect(info).toEqual({ ciclo, origen: 'criterios', ciclosVinculados: [ciclo], incoherente: false })
  })

  it('criterios de varios ciclos: aviso de incoherencia, sin inventar uno', () => {
    const info = cicloEfectivo({}, ['EF.3C.1.1', 'EF.2C.1.1'])
    expect(info.incoherente).toBe(true)
    expect(info.ciclo).toBeUndefined()
    expect(info.ciclosVinculados).toEqual([2, 3])
    expect(textoCicloRubrica(info)).toBe('Varios ciclos (3º-4º y 5º-6º)')
  })

  it('sin criterios vinculados manda el manual; sin manual, «Sin ciclo»', () => {
    expect(cicloEfectivo({ ciclo: 2 }, [])).toMatchObject({ ciclo: 2, origen: 'manual' })
    const sin = cicloEfectivo({}, [])
    expect(sin).toMatchObject({ origen: 'ninguno', incoherente: false })
    expect(sin.ciclo).toBeUndefined()
    expect(textoCicloRubrica(sin)).toBe('Sin ciclo')
  })
})

describe('filtros del banco', () => {
  const de = (c?: 1 | 2 | 3): CicloRubrica => cicloEfectivo({ ciclo: c }, [])
  it('por ciclo, y la incoherente entra en cada uno de los suyos', () => {
    expect(pasaFiltroCiclo(de(2), 2)).toBe(true)
    expect(pasaFiltroCiclo(de(2), 'sin')).toBe(false)
    expect(pasaFiltroCiclo(de(), 'sin')).toBe(true)
    const mixta = cicloEfectivo({}, ['EF.1C.1.1', 'EF.2C.1.1'])
    expect(pasaFiltroCiclo(mixta, 1)).toBe(true)
    expect(pasaFiltroCiclo(mixta, 2)).toBe(true)
    expect(pasaFiltroCiclo(mixta, 3)).toBe(false)
    expect(pasaFiltroCiclo(mixta, 'sin')).toBe(false)
  })
  it('por carpeta; una carpeta que ya no existe cuenta como «Sin carpeta»', () => {
    const existe = new Set(['a'])
    expect(pasaFiltroCarpeta({ carpetaId: 'a' }, 'a', existe)).toBe(true)
    expect(pasaFiltroCarpeta({ carpetaId: 'zz' }, 'sin', existe)).toBe(true)
    expect(pasaFiltroCarpeta({}, 'sin', existe)).toBe(true)
    expect(pasaFiltroCarpeta({}, 'todas', existe)).toBe(true)
  })
})

describe('desplegable del Cuaderno', () => {
  const carpetas: CarpetaRubrica[] = [
    { id: 'k2', nombre: 'Zeta', orden: 1 },
    { id: 'k1', nombre: 'Alfa', orden: 0 },
  ]
  const rubricas = [
    rub('sin', 'Sin nada'),
    rub('c3', 'Tercero'),
    rub('c1', 'Primero'),
    rub('c2b', 'Bote', { carpetaId: 'k2' }),
    rub('c2a', 'Zancada'),
    rub('c2c', 'Carrera', { carpetaId: 'k1' }),
    rub('mix', 'Mixta'),
  ]
  const ciclos = new Map<string, CicloRubrica>([
    ['sin', cicloEfectivo({}, [])],
    ['c3', cicloEfectivo({}, ['EF.3C.1.1'])],
    ['c1', cicloEfectivo({ ciclo: 1 }, [])],
    ['c2b', cicloEfectivo({}, ['EF.2C.2.2'])],
    ['c2a', cicloEfectivo({ ciclo: 2 }, [])],
    ['c2c', cicloEfectivo({ ciclo: 2 }, [])],
    ['mix', cicloEfectivo({}, ['EF.1C.1.1', 'EF.3C.1.1'])],
  ])

  it('grupo de 4º (ciclo 2): su ciclo, los otros marcados, varios y sin ciclo al final', () => {
    const grupos = gruposSelectorRubricas(rubricas, ciclos, carpetas, 2)
    expect(grupos.map((g) => g.etiqueta)).toEqual([
      '2.º ciclo · 3º-4º (este grupo)',
      '1.er ciclo · 1º-2º (otro ciclo)',
      '3.er ciclo · 5º-6º (otro ciclo)',
      'Varios ciclos (revisar)',
      'Sin ciclo',
    ])
    // Dentro: por carpeta en su orden (Alfa, Zeta), sin carpeta al final; luego título.
    expect(grupos[0].opciones.map((o) => [o.carpeta, o.rubrica.titulo])).toEqual([
      ['Alfa', 'Carrera'],
      ['Zeta', 'Bote'],
      [undefined, 'Zancada'],
    ])
    // Ninguna rúbrica se pierde ni se repite.
    expect(grupos.flatMap((g) => g.opciones.map((o) => o.rubrica.id)).sort()).toEqual(
      rubricas.map((r) => r.id).sort(),
    )
  })

  it('sin ciclo de grupo (Infantil): ciclos en orden y sin marcas', () => {
    const grupos = gruposSelectorRubricas(rubricas, ciclos, carpetas, undefined)
    expect(grupos.slice(0, 3).map((g) => g.clave)).toEqual(['c1', 'c2', 'c3'])
    expect(grupos[0].etiqueta).toBe('1.er ciclo · 1º-2º')
  })
})

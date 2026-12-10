import { expect, test, type Page } from '@playwright/test'

/**
 * Banco de rúbricas: carpetas, ciclo y desplegable del Cuaderno, en un
 * navegador real y en los dos viewports.
 */

async function sembrar(page: Page) {
  await page.clock.setFixedTime(new Date('2026-10-21T08:00:00'))
  await page.goto('/#/hoy')
  await page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts')
    await db.cursos.put({
      id: 'c-e2e', nombre: '2026-2027', activo: true, inicio: '2026-09-01', fin: '2027-06-30',
      trimestres: [{ n: 1, inicio: '2026-09-07', fin: '2026-12-22' }], festivos: [],
    } as never)
    await db.grupos.put({
      id: 'g4', cursoEscolarId: 'c-e2e', nombre: '4ºA', etapa: 'primaria', nivel: 4,
      color: '#006A80', orden: 0, horario: [],
    } as never)
    await db.alumnos.put({
      id: 'a1', grupoId: 'g4', nombre: 'Ana', apellidos: 'Prueba', alias: '', activo: true,
    } as never)
    const niveles = [{ id: 'n1', etiqueta: 'Logrado', valor: 10 }]
    const r = (id: string, titulo: string, extra = {}) =>
      db.rubricas.put({ id, titulo, niveles, criterios: [{ id: `k-${id}`, titulo: 'C', pesoPct: 0 }], ...extra } as never)
    await r('r1', 'Salto de longitud', { ciclo: 2 })
    await r('r2', 'Bote y pase', { ciclo: 1 })
    await r('r3', 'Lanzamiento', { ciclo: 3 })
    await r('r4', 'Expresión corporal')
    await r('r5', 'Carrera de relevos', { ciclo: 2 })
  })
}

const sinScrollLateral = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

async function crearCarpeta(page: Page, nombre: string) {
  await page.getByRole('button', { name: 'Nueva carpeta' }).click()
  await page.getByLabel('Nombre', { exact: true }).fill(nombre)
  await page.getByRole('button', { name: 'Crear carpeta' }).click()
}

async function moverA(page: Page, rubrica: string, carpeta: string) {
  await page.getByRole('button', { name: `Mover ${rubrica} a una carpeta` }).click()
  await page.getByRole('dialog').getByRole('button', { name: carpeta }).click()
}

const seccion = (page: Page, nombre: string) => page.getByRole('region', { name: nombre })

test('carpetas, filtro por ciclo, eliminar y deshacer, y orden del desplegable en 4º', async ({ page }) => {
  await sembrar(page)
  await page.goto('/#/rubricas')

  // Dos carpetas y mover rúbricas: una desde su botón, dos con selección múltiple.
  await crearCarpeta(page, 'Atletismo')
  await crearCarpeta(page, 'Habilidades')
  await moverA(page, 'Salto de longitud', 'Atletismo')
  await page.getByRole('button', { name: 'Seleccionar' }).click()
  await page.getByRole('checkbox', { name: /Bote y pase/ }).check()
  await page.getByRole('checkbox', { name: /Lanzamiento/ }).check()
  await page.getByRole('button', { name: 'Mover a carpeta' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Habilidades' }).click()

  await expect(seccion(page, 'Atletismo').getByRole('heading')).toContainText('(1)')
  await expect(seccion(page, 'Habilidades').getByRole('heading')).toContainText('(2)')
  await expect(seccion(page, 'Sin carpeta').getByRole('heading')).toContainText('(2)')
  // El ciclo se lee como texto.
  await expect(seccion(page, 'Atletismo')).toContainText('3º-4º')
  expect(await sinScrollLateral(page)).toBe(true)

  // Filtro por ciclo: 3º-4º → solo Salto y Carrera.
  await page.getByRole('group', { name: 'Filtrar por ciclo' }).getByRole('button', { name: '3º-4º' }).click()
  await expect(page.getByRole('button', { name: /^Duplicar/ })).toHaveCount(2)
  await page.getByRole('group', { name: 'Filtrar por ciclo' }).getByRole('button', { name: 'Sin ciclo' }).click()
  await expect(page.getByRole('button', { name: /^Duplicar/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Duplicar Expresión corporal' })).toBeVisible()
  await page.getByRole('group', { name: 'Filtrar por ciclo' }).getByRole('button', { name: 'Todos' }).click()

  // Eliminar «Habilidades»: previa con sus rúbricas, que pasan a «Sin carpeta».
  await page.getByRole('button', { name: 'Opciones de la carpeta Habilidades' }).click()
  await page.getByRole('button', { name: 'Eliminar carpeta' }).click()
  const previa = page.getByRole('dialog')
  await expect(previa).toContainText('Bote y pase')
  await expect(previa).toContainText('Lanzamiento')
  await previa.getByRole('button', { name: 'Eliminar', exact: true }).click()
  await expect(seccion(page, 'Habilidades')).toHaveCount(0)
  await expect(seccion(page, 'Sin carpeta').getByRole('heading')).toContainText('(4)')
  await expect(page.getByRole('button', { name: /^Duplicar/ })).toHaveCount(5)

  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(seccion(page, 'Habilidades').getByRole('heading')).toContainText('(2)')
  await expect(seccion(page, 'Sin carpeta').getByRole('heading')).toContainText('(2)')

  // Cuaderno de 4º: primero su ciclo, luego los otros marcados, al final sin ciclo.
  await page.goto('/#/cuaderno/g4')
  await page.getByRole('button', { name: 'Nueva columna' }).last().click()
  await page.getByRole('dialog').getByRole('button', { name: /^Rúbrica/ }).click()
  const grupos = await page
    .locator('#col-rubrica optgroup')
    .evaluateAll((gs) =>
      gs.map((g) => [
        g.getAttribute('label'),
        [...g.querySelectorAll('option')].map((o) => o.textContent),
      ]),
    )
  expect(grupos).toEqual([
    ['2.º ciclo · 3º-4º (este grupo)', ['Atletismo · Salto de longitud (1 criterios)', 'Carrera de relevos (1 criterios)']],
    ['1.er ciclo · 1º-2º (otro ciclo)', ['Habilidades · Bote y pase (1 criterios)']],
    ['3.er ciclo · 5º-6º (otro ciclo)', ['Habilidades · Lanzamiento (1 criterios)']],
    ['Sin ciclo', ['Expresión corporal (1 criterios)']],
  ])
  expect(await sinScrollLateral(page)).toBe(true)
})

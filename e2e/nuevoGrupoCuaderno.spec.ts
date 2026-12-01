import { expect, test, type Page } from '@playwright/test'

/**
 * Crear un grupo desde el Cuaderno: la misma hoja de «Grupos», y siempre se
 * vuelve al Cuaderno.
 */

async function sembrar(page: Page, conGrupo = true) {
  await page.clock.setFixedTime(new Date('2026-10-21T08:00:00'))
  await page.goto('/#/hoy')
  await page.evaluate(async (conGrupo) => {
    const { db } = await import('/src/db/db.ts')
    await db.cursos.put({
      id: 'c-e2e', nombre: '2026-2027', activo: true, inicio: '2026-09-01', fin: '2027-06-30',
      trimestres: [{ n: 1, inicio: '2026-09-07', fin: '2026-12-22' }], festivos: [],
    } as never)
    if (conGrupo)
      await db.grupos.put({
        id: 'g1', cursoEscolarId: 'c-e2e', nombre: '6ºA', etapa: 'primaria', nivel: 6,
        color: '#006A80', orden: 0, horario: [],
      } as never)
  }, conGrupo)
  // Desde el menú, como llega el maestro.
  await page.getByRole('link', { name: 'Cuaderno' }).or(page.getByRole('button', { name: 'Cuaderno' })).first().click()
  await expect(page).toHaveURL(/#\/cuaderno$/)
}

async function abrirAlta(page: Page, proyecto: string) {
  if (proyecto === 'movil') await page.getByRole('button', { name: /Cambiar de grupo/ }).click()
  await page.getByRole('button', { name: 'Nuevo grupo', exact: true }).click()
  return page.getByRole('dialog', { name: 'Nuevo grupo' })
}

const grupoElegido = (page: Page, proyecto: string, nombre: string) =>
  proyecto === 'movil'
    ? page.getByRole('button', { name: `Grupo: ${nombre}. Cambiar de grupo` })
    : page.getByRole('group', { name: 'Grupo' }).getByRole('button', { name: nombre, pressed: true })

test('cancelar y «Atrás» vuelven al Cuaderno', async ({ page }, info) => {
  await sembrar(page)
  let hoja = await abrirAlta(page, info.project.name)
  await hoja.getByRole('button', { name: 'Cerrar' }).click()
  await expect(hoja).toBeHidden()
  await expect(page).toHaveURL(/#\/cuaderno$/)

  hoja = await abrirAlta(page, info.project.name)
  await page.goBack()
  await expect(hoja).toBeHidden()
  await expect(page).toHaveURL(/#\/cuaderno$/)
  // El historial queda como estaba: un «Atrás» más sale a Hoy.
  await page.goBack()
  await expect(page).toHaveURL(/#\/hoy$/)
})

test('al guardar vuelve al Cuaderno con el grupo nuevo elegido', async ({ page }, info) => {
  await sembrar(page)
  const hoja = await abrirAlta(page, info.project.name)
  await hoja.getByLabel('Nombre').fill('5ºB')
  await hoja.getByRole('button', { name: 'Crear grupo' }).click()
  await expect(hoja).toBeHidden()
  await expect(page).toHaveURL(/#\/cuaderno$/)
  await expect(grupoElegido(page, info.project.name, '5ºB')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/#\/hoy$/)
})

test('entrando por /cuaderno/:id, la ruta pasa al grupo nuevo', async ({ page }, info) => {
  await sembrar(page)
  await page.goto('/#/cuaderno/g1')
  const hoja = await abrirAlta(page, info.project.name)
  await hoja.getByLabel('Nombre').fill('5ºB')
  await hoja.getByRole('button', { name: 'Crear grupo' }).click()
  await expect(grupoElegido(page, info.project.name, '5ºB')).toBeVisible()
  await expect(page).not.toHaveURL(/g1$/)
})

test('sin grupos, el estado vacío ofrece «Crear grupo»', async ({ page }, info) => {
  await sembrar(page, false)
  await page.getByRole('button', { name: 'Crear grupo' }).click()
  const hoja = page.getByRole('dialog', { name: 'Nuevo grupo' })
  await hoja.getByLabel('Nombre').fill('5ºB')
  await hoja.getByRole('button', { name: 'Crear grupo' }).click()
  await expect(hoja).toBeHidden()
  await expect(page).toHaveURL(/#\/cuaderno$/)
  await expect(grupoElegido(page, info.project.name, '5ºB')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

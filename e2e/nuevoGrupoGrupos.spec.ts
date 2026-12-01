import { expect, test, type Page } from '@playwright/test'

/**
 * Regresión: «Grupos» ofrece crear grupo, con y sin grupos, y el alta siempre
 * vuelve a la lista. Corre en los proyectos «movil» y «escritorio».
 */

async function entrar(page: Page, conGrupo: boolean) {
  await page.goto('/#/hoy')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  if (conGrupo)
    await page.evaluate(async () => {
      const { db } = await import('/src/db/db.ts')
      const { obtenerCursoActivo } = await import('/src/db/curso.ts')
      await db.grupos.put({
        id: 'g1', cursoEscolarId: (await obtenerCursoActivo()).id, nombre: '6ºA',
        etapa: 'primaria', nivel: 6, color: '#006A80', orden: 0, horario: [],
      } as never)
    })
  // Desde el menú, como llega el maestro.
  await page.getByRole('link', { name: 'Grupos' }).or(page.getByRole('button', { name: 'Grupos', exact: true })).first().click()
  await expect(page).toHaveURL(/#\/grupos$/)
}

const hojaAlta = (page: Page) => page.getByRole('dialog', { name: 'Nuevo grupo' })

async function crearYVolver(page: Page) {
  const hoja = hojaAlta(page)
  await hoja.getByLabel('Nombre').fill('5ºB')
  await hoja.getByRole('button', { name: 'Crear grupo' }).click()
  await expect(hoja).toBeHidden()
  await expect(page).toHaveURL(/#\/grupos$/)
  await expect(page.getByRole('button', { name: /^5ºB/ })).toBeVisible()
  // El historial queda como estaba: «Atrás» sale al origen real.
  await page.goBack()
  await expect(page).toHaveURL(/#\/hoy$/)
}

for (const conGrupo of [true, false]) {
  test.describe(conGrupo ? 'con grupos' : 'sin grupos', () => {
    test('la cabecera ofrece «+ Grupo» con aspecto de botón y crear vuelve a Grupos', async ({ page }) => {
      await entrar(page, conGrupo)
      const boton = page.getByRole('button', { name: '+ Grupo' })
      await expect(boton).toBeInViewport()
      const fondo = (el: Element) => getComputedStyle(el).backgroundColor
      expect(await boton.evaluate(fondo)).not.toBe(await page.locator('header').evaluate(fondo))
      await boton.click()
      await crearYVolver(page)
    })

    test('cancelar y «Atrás» cierran la hoja y dejan en Grupos', async ({ page }) => {
      await entrar(page, conGrupo)
      await page.getByRole('button', { name: '+ Grupo' }).click()
      await hojaAlta(page).getByRole('button', { name: 'Cerrar' }).click()
      await expect(hojaAlta(page)).toBeHidden()
      await expect(page).toHaveURL(/#\/grupos$/)
      await page.getByRole('button', { name: '+ Grupo' }).click()
      await expect(hojaAlta(page)).toBeVisible()
      await page.goBack()
      await expect(hojaAlta(page)).toBeHidden()
      await expect(page).toHaveURL(/#\/grupos$/)
      await page.goBack()
      await expect(page).toHaveURL(/#\/hoy$/)
    })
  })
}

test('sin grupos, el estado vacío ofrece «Crear grupo» y vuelve a Grupos', async ({ page }) => {
  await entrar(page, false)
  await page.getByRole('button', { name: 'Crear grupo' }).click()
  await crearYVolver(page)
})

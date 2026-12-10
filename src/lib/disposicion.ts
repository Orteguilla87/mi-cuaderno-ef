/**
 * Ancho y disposición de las vistas principales, por vista y por viewport.
 * ÚNICO sitio donde se fijan: tres veces un cambio pensado para escritorio, o
 * una rejilla sin columnas, se coló en móvil (Planificador, Hoy y otra vez
 * Planificador) porque cada pantalla tenía su literal suelto.
 *
 * Reglas:
 * - Cada entrada la consume UNA sola vista. Aunque dos literales coincidan, no
 *   se comparten: ensanchar una vista no puede arrastrar a otra.
 * - Toda rejilla de tarjetas empieza por `grid-cols-1` (= `minmax(0, 1fr)`).
 *   Sin él la pista implícita es `auto`, mide el título `truncate` sin cortar y
 *   un título largo ensancha la tarjeta más allá de la pantalla del móvil.
 * - Lo de escritorio lleva `lg:` dentro del propio valor (el corte de la barra
 *   lateral): usado donde sea, nunca afecta al móvil.
 * - Literales enteros, para que Tailwind los encuentre al escanear.
 *
 * `e2e/desborde.spec.ts` comprueba en un navegador real que ninguna vista
 * principal produce scroll lateral en móvil.
 */
export const DISPOSICION = {
  /** Hoy · Día y Semana: tarjetas de clase, una por fila (dos en apaisado). */
  hoy: { rejilla: 'grid grid-cols-1 gap-2 apaisado:grid-cols-2' },
  /** Hoy · clases quitadas de ese día. */
  hoyCanceladas: { rejilla: 'grid grid-cols-1 gap-2 apaisado:grid-cols-2' },

  /** Planificador · Semana: tarjetas apiladas en móvil, dos por fila en escritorio. */
  planSemana: { rejilla: 'grid grid-cols-1 gap-2 apaisado:grid-cols-2 lg:grid-cols-2' },
  /** Planificador · Semana: clases quitadas de ese día. */
  planSemanaCanceladas: { rejilla: 'grid grid-cols-1 gap-2 apaisado:grid-cols-2 lg:grid-cols-2' },

  /**
   * Planificador · Grupo.
   * - movil: un grupo cada vez (el del desplegable), al ancho del contenedor.
   * - escritorioTira: todos los grupos en paralelo, con scroll horizontal
   *   DENTRO de la tira (la página no se ensancha). Oculta en móvil.
   * - escritorioColumna: 33rem (1,5 × los 22rem de antes) para leer completos
   *   títulos del tipo «SESIÓN DE LECTURA · Libro B, bloque 2».
   */
  planGrupo: {
    movil: 'w-full space-y-4 lg:hidden',
    escritorioTira: 'hidden gap-4 overflow-x-auto pb-2 pr-4 lg:flex',
    escritorioColumna: 'lg:w-[33rem]',
  },

  /**
   * Rúbricas (banco).
   * - cuerpo: en móvil todo apilado; en escritorio filtros en una columna
   *   fija a la izquierda y el listado a la derecha.
   * - filtros: pegados arriba en escritorio para no perderlos al bajar.
   * - rejilla: una tarjeta por fila en móvil, dos en escritorio ancho.
   */
  rubricas: {
    cuerpo: 'grid grid-cols-1 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-start',
    filtros: 'space-y-3 lg:sticky lg:top-4',
    rejilla: 'grid grid-cols-1 gap-2 xl:grid-cols-2',
  },

  /** Grupos: tarjetas de grupo. */
  grupos: { rejilla: 'grid grid-cols-1 gap-3 apaisado:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3' },

  /** Calendario: clases del día elegido. */
  calendario: { rejilla: 'grid grid-cols-1 gap-2 apaisado:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3' },
  /** Calendario: clases quitadas del día elegido. */
  calendarioCanceladas: { rejilla: 'grid grid-cols-1 gap-2 apaisado:grid-cols-2 lg:grid-cols-2' },

  /**
   * Hoja «Pasar programación al siguiente día».
   * - movil: una columna; cada movimiento salta de línea, sin scroll lateral.
   * - escritorio: panel ancho, grupos a la izquierda y previa a la derecha,
   *   movimientos en dos columnas.
   */
  pasarDia: {
    panelEscritorio: 'lg:max-w-5xl',
    cuerpo: 'grid grid-cols-1 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]',
    movimientos: 'grid grid-cols-1 gap-1 lg:grid-cols-2 lg:gap-x-6',
  },

  /**
   * Hoja de evaluación de rúbrica del Cuaderno. Solo escritorio: todo lleva
   * `lg:`, el móvil es el de la hoja inferior.
   * - panel: ocupa el área de contenido (a la derecha de la barra lateral de
   *   15rem) con 1rem por lado y casi todo el alto; la tabla se queda el resto.
   * - criterio: mínimo legible de 220 px (204 + el relleno de la celda). Va en
   *   un bloque dentro del `th`, porque una celda de tabla no respeta su propio
   *   `min-width`. El texto se parte en líneas; si no caben, scroll horizontal.
   */
  rubrica: {
    panel:
      'lg:ml-60 lg:flex lg:h-[96dvh] lg:max-h-[96dvh] lg:w-[calc(100%-17rem)] lg:max-w-none lg:flex-col',
    tirador: 'lg:hidden',
    // Sin relleno lateral: esos 32 px son para los criterios.
    desplazable: 'lg:max-h-none lg:min-h-0 lg:flex-1 lg:px-0',
    tabla: 'lg:w-full',
    criterio: 'lg:min-w-[204px]',
  },

  /**
   * Cuaderno · «Nº» de lista, delante del nombre dentro de la columna
   * congelada. La columna se ensancha EXACTAMENTE lo que ocupa (`*Px` = ancho
   * + el `gap-1` de 4 px): sin eso, Nº + nivel + botones +/− no caben en los
   * 120 px de móvil, la celda desborda y la primera nota queda bajo la columna
   * fija. La rejilla tiene scroll propio: la página no se ensancha.
   * - movil: 20 px, cabe «25» en cifras tabulares de 12 px.
   * - escritorio: 32 px, con aire.
   */
  cuadernoNumero: {
    movil: 'w-5',
    movilPx: 24,
    escritorio: 'lg:w-8',
    escritorioPx: 36,
  },
} as const

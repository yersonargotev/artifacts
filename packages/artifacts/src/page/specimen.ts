import { pageThemes, type Snapshot } from '@yargote/artifacts-contracts';
import { specimenDirections } from './design.ts';

/** A page that uses every component, so a design change can be reviewed in each theme and direction, light and dark, before it reaches every page. */
export const specimen: Pick<Snapshot, 'metadata' | 'content' | 'files'> = {
  metadata: { title: 'Muestrario de componentes', description: 'Cada componente de una página con datos de ejemplo.' },
  content: { kind: 'page', text: `<header><p>Muestrario · diseño de páginas</p><h1>Componentes de una página</h1><p>Cada componente de la plataforma con datos de ejemplo, para revisar un rediseño antes de que llegue a todas las páginas.</p></header>
<stats><stat value="34">Registros</stat><stat value="23">Abiertos</stat><stat value="4">Requieren atención</stat><stat value="98,6 %">Pruebas en verde</stat></stats>
<toc></toc>
<section><h2>Estados y notas</h2><p>Una pill marca el estado de algo: <pill>Borrador</pill> <pill tone="accent">En revisión</pill> <pill tone="ok">Aprobado</pill> <pill tone="warn">Pendiente</pill> <pill tone="bad">Fallido</pill></p>
<note><p><strong>Nota.</strong> Una nota marca una sola afirmación con consecuencias, no un párrafo cualquiera.</p></note>
<note tone="ok"><p><strong>Listo.</strong> La migración terminó sin errores.</p></note>
<note tone="warn"><p><strong>Cuidado.</strong> El parqueadero se llena antes de las diez.</p></note>
<note tone="bad"><p><strong>Bloqueado.</strong> Falta la aprobación del presupuesto.</p></note></section>
<section><h2>Tabla</h2><table><caption>Gastos del viaje a Guatapé</caption><thead><tr><th scope="col">Día</th><th scope="col">Concepto</th><th scope="col">Estado</th><th scope="col">Total</th></tr></thead><tbody>
<tr><td>Sábado</td><td>Transporte y almuerzo en la plaza principal</td><td><pill tone="ok">Pagado</pill></td><td>120 000 COP</td></tr>
<tr><td>Domingo</td><td>Lancha y entrada a la piedra</td><td><pill tone="warn">Pendiente</pill></td><td>85 000 COP</td></tr>
<tr><td>Lunes</td><td>Regreso</td><td><pill>Sin pagar</pill></td><td>−12 500 COP</td></tr>
</tbody></table></section>
<section><h2>Filas expandibles</h2><rows>
<details><summary><b>#2088</b> Paralelizar la búsqueda y el listado <pill tone="ok">Build en verde</pill></summary><dl><dt>Siguiente paso</dt><dd>Esperar la revisión del equipo.</dd><dt>Rama</dt><dd><code>refactor/search-parallel-fetch</code></dd></dl></details>
<details open><summary><b>#2087</b> Revisar los contrastes del tema oscuro <pill tone="warn">En curso</pill></summary><p>Los textos secundarios bajan de 4,5:1 sobre las superficies hundidas.</p></details>
<details><summary><b>#2086</b> Configuración temporal del espacio de trabajo <pill>Cerrado</pill></summary><p>Cerrado sin fusionar por el dueño.</p></details>
</rows>
<details><summary>Un bloque expandible suelto</summary><p>Fuera de una lista de filas, un bloque expandible es una tarjeta.</p></details></section>
<section><h2>Gráficos</h2><grid>
<panel><h3>Gasto por día</h3><chart type="bar" label="Gasto por día" unit="COP"><data value="120000">Sábado</data><data value="85000">Domingo</data><data value="42000">Lunes</data><data value="9500">Martes</data></chart></panel>
<panel><h3>Variación frente a octubre</h3><chart type="bar" label="Variación frente a octubre" unit="%"><data value="12.5">Transporte</data><data value="-8">Comida</data><data value="3.2">Hospedaje</data><data value="-15.4">Entradas</data></chart></panel>
<panel><h3>Visitas por mes</h3><chart type="line" label="Visitas por mes"><data value="1200">Ene</data><data value="1350">Feb</data><data value="1280">Mar</data><data value="1620">Abr</data><data value="1900">May</data><data value="1750">Jun</data><data value="2100">Jul</data><data value="2380">Ago</data><data value="2210">Sep</data><data value="2540">Oct</data><data value="2900">Nov</data><data value="3120">Dic</data></chart></panel>
<panel><h3>Reparto del presupuesto</h3><chart type="donut" label="Reparto del presupuesto" unit="COP"><data value="120000">Transporte</data><data value="85000">Lancha</data><data value="42000">Comida</data><data value="30000">Hospedaje</data><data value="18000">Entradas</data><data value="9500">Otros</data></chart></panel>
<panel><h3>Visitas por canal</h3><chart type="line" label="Visitas por canal"><series name="Web"><data value="820">Ene</data><data value="910">Feb</data><data value="870">Mar</data><data value="1040">Abr</data><data value="1180">May</data><data value="1260">Jun</data></series><series name="Móvil"><data value="540">Ene</data><data value="620">Feb</data><data value="700">Mar</data><data value="760">Abr</data><data value="930">May</data><data value="1110">Jun</data></series><series name="Correo"><data value="310">Ene</data><data value="280">Feb</data><data value="330">Mar</data><data value="300">Abr</data><data value="350">May</data><data value="340">Jun</data></series></chart></panel>
<panel><h3>Horas por equipo</h3><chart type="area" label="Horas por equipo" unit="h"><series name="Diseño"><data value="32">S1</data><data value="40">S2</data><data value="36">S3</data><data value="44">S4</data><data value="38">S5</data></series><series name="Plataforma"><data value="48">S1</data><data value="52">S2</data><data value="60">S3</data><data value="56">S4</data><data value="64">S5</data></series><series name="Soporte"><data value="20">S1</data><data value="18">S2</data><data value="26">S3</data><data value="22">S4</data><data value="24">S5</data></series></chart></panel>
<panel><h3>Gasto por día y concepto</h3><chart type="stacked" label="Gasto por día y concepto" unit="COP"><series name="Transporte"><data value="60000">Sábado</data><data value="25000">Domingo</data><data value="40000">Lunes</data></series><series name="Comida"><data value="45000">Sábado</data><data value="38000">Domingo</data><data value="12000">Lunes</data></series><series name="Entradas"><data value="15000">Sábado</data><data value="22000">Domingo</data></series></chart></panel>
<panel><h3>Precio frente a distancia</h3><chart type="scatter" label="Precio por noche frente a distancia al embalse" unit="COP"><series name="Hoteles"><data x="0.4" value="210000">Hotel del Lago</data><data x="1.2" value="180000">Hotel Plaza</data><data x="2.5" value="150000">Hotel Zócalo</data><data x="4.1" value="120000">Hotel Montaña</data></series><series name="Hostales"><data x="0.8" value="90000">Hostal Muelle</data><data x="1.9" value="70000">Hostal Colores</data><data x="3.3" value="55000">Hostal Piedra</data><data x="5" value="45000">Hostal Vereda</data></series></chart></panel>
</grid></section>
<section><h2>Diagrama</h2><figure><svg viewBox="0 0 480 120" width="480" height="120" aria-label="Una página va de la fuente a la validación y al render">
<g stroke="line" fill="surface"><rect x="2" y="30" width="128" height="60" rx="10"></rect><rect x="176" y="30" width="128" height="60" rx="10"></rect><rect x="350" y="30" width="128" height="60" rx="10"></rect></g>
<g stroke="accent" stroke-width="2"><line x1="134" y1="60" x2="172" y2="60"></line><line x1="308" y1="60" x2="346" y2="60"></line></g>
<g fill="fg" font-size="17" text-anchor="middle"><text x="66" y="66">Fuente</text><text x="240" y="66">Validación</text><text x="414" y="66">Render</text></g>
</svg><figcaption>Figura 1. El guardado valida la fuente y el servidor la arma al servirla.</figcaption></figure></section>
<section><h2>Composición</h2><columns>
<div><h3>Columna uno</h3><p>Las columnas reparten el ancho por igual y se apilan en pantallas angostas.</p></div>
<div><h3>Columna dos</h3><p>Cada hijo es una columna, así que dos o tres bloques bastan.</p></div>
<div><h3>Columna tres</h3><p>Funcionan sin scripts en cualquier navegador.</p></div>
</columns>
<sidebar><div><h3>Contenido principal</h3><p>La barra lateral pone el contenido principal junto a un aside más angosto. El aside va al final, o al inicio cuando aparece primero.</p><p>En pantallas angostas los dos se apilan.</p></div><aside><panel><h3>Ficha</h3><dl><dt>Dueño</dt><dd>Equipo de plataforma</dd><dt>Actualizado</dt><dd><time datetime="2026-12-13">13 de diciembre de 2026</time></dd></dl></panel></aside></sidebar></section>
<section><h2>Código</h2><p>Un bloque de código se resalta en el servidor con los colores del tema, sin scripts.</p>
<code lang="ts" filename="src/gastos.ts" lines highlight="4-5">import { convertir } from './moneda';

export function total(gastos: Gasto[], moneda = 'COP'): number {
  const pagados = gastos.filter((gasto) => gasto.estado === 'pagado');
  return pagados.reduce((suma, gasto) => suma + convertir(gasto.valor, moneda), 0);
}</code>
<code lang="python" filename="presupuesto.py" diff lines> def restante(presupuesto, gastos):
-    return presupuesto - sum(gastos)
+    usados = [gasto for gasto in gastos if gasto &gt; 0]
+    return presupuesto - sum(usados)</code>
<code lang="shell">pnpm artifacts themes
pnpm artifacts read --project viajes --slug guatape</code>
<code lang="cobol">MOVE TOTAL-GASTOS TO SALDO.</code></section>
<section><h2>Tarjetas</h2><grid>
<card title="Viaje a Guatapé" eyebrow="Proyecto · Viajes" meta="12 al 14 de diciembre" status="Confirmado" tone="ok" href="https://example.com/guatape" image="portada.svg"><p>Transporte, lancha y hospedaje reservados para cuatro personas.</p></card>
<card title="Revisar contrastes" eyebrow="#2087" meta="Equipo de diseño" status="En curso" tone="warn"><p>Los textos secundarios del tema oscuro.</p></card>
<card title="Presupuesto aprobado" eyebrow="Finanzas" status="Listo" tone="accent" variant="subtle"><p>Una tarjeta suave toma el tinte de su tono.</p></card>
<card title="Migración pendiente" eyebrow="Plataforma" status="Bloqueado" tone="bad" variant="outline" size="sm"><p>Una tarjeta con borde y menos aire.</p></card>
<card title="Lanzamiento" eyebrow="Hito" meta="Enero de 2027" status="Próximo" tone="accent" variant="solid" size="lg"><p>Una tarjeta sólida destaca un solo elemento.</p></card>
<card title="Resumen del trimestre" eyebrow="Ancho doble" span="2"><p>Con span, una tarjeta ocupa dos o tres columnas de la cuadrícula cuando caben.</p></card>
</grid>
<grid><panel variant="subtle"><h3>Panel suave</h3><p>Agrupa contenido sin estructura.</p></panel><panel variant="outline"><h3>Panel con borde</h3><p>Solo un borde en el tono neutro.</p></panel><panel variant="solid"><h3>Panel sólido</h3><p>El texto contrasta con el relleno.</p><details><summary>Una caja dentro</summary><p>Conserva su propia superficie.</p></details></panel></grid></section>
<section><h2>Pasos y línea de tiempo</h2><columns>
<steps><step title="Reservar el transporte" tone="ok">Bus de las seis desde la terminal del norte.</step><step title="Comprar la entrada">La piedra abre a las ocho.</step><step title="Subir los 740 escalones" tone="neutral">Llevar agua y bloqueador.</step></steps>
<timeline><event date="10 dic 2026" title="Propuesta" tone="neutral">El equipo eligió el destino.</event><event date="12 dic 2026" title="Reservas" tone="ok">Hotel y lancha confirmados.</event><event date="14 dic 2026" title="Regreso">Salida a las cuatro de la tarde.</event></timeline>
</columns></section>
<section><h2>Avisos</h2>
<callout title="Información">El parqueadero del embalse cobra por hora.</callout>
<callout tone="tip" title="Consejo">Sube a la piedra antes de las diez para evitar la fila.</callout>
<callout tone="ok" title="Listo">Las reservas quedaron confirmadas.</callout>
<callout tone="warn" title="Cuidado" variant="outline">La lancha no sale con lluvia fuerte.</callout>
<callout tone="bad" title="Bloqueado" variant="solid">Falta la aprobación del presupuesto.</callout></section>
<section><h2>Pestañas</h2><tabs>
<tab label="pnpm"><code lang="shell">pnpm add @yargote/artifacts-cli</code></tab>
<tab label="npm"><code lang="shell">npm install @yargote/artifacts-cli</code></tab>
<tab label="Notas"><p>Sin scripts, cada pestaña se ve como una sección con su etiqueta como título.</p></tab>
</tabs></section>
<section><h2>Progreso</h2><grid>
<meter value="72">Cobertura de pruebas</meter>
<meter value="3" max="8" tone="warn" size="sm">Tareas del sprint</meter>
<meter value="95" tone="ok" size="lg">Presupuesto ejecutado</meter>
<meter value="18" tone="bad">Errores sin revisar</meter>
<meter value="40" tone="neutral">Espacio usado</meter>
</grid></section>
<section><h2>Árbol y comparación</h2><columns>
<tree>packages/
  artifacts/
    src/
      page/
        components.ts  # componentes nuevos
        vocabulary.ts  # catálogo
  contracts/
    src/page.ts
README.md</tree>
<compare><side label="Antes" tone="bad"><p>Cada índice se escribía a mano y se desactualizaba.</p></side><side label="Después" tone="ok"><p>La plataforma arma el índice desde los títulos.</p></side></compare>
</columns></section>
<section><h2>Texto</h2><p>El texto corrido se queda cerca de 70 caracteres por línea. Usa <code>código</code> para identificadores, <kbd>⌘K</kbd> para teclas, <mark>resaltado</mark> para lo que importa y <a href="#tabla">enlaces</a> para ir a otra parte.</p>
<blockquote><p>Una cita se aparta del texto con una línea a la izquierda.</p></blockquote>
<ul><li>Llevar efectivo.</li><li>Subir temprano a la piedra.</li></ul>
<ol><li>Salida a las seis.</li><li>Regreso a las ocho.</li></ol>
<pre><code>pnpm dev
open http://127.0.0.1:4321/specimen</code></pre></section>
<footer><p>Fuente: datos de ejemplo del muestrario. Diciembre de 2026.</p></footer>` },
  files: [{ path: 'portada.svg', mediaType: 'image/svg+xml', encoding: 'utf8', data: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#1e66f5"/><circle cx="250" cy="40" r="90" fill="#7287fd"/><circle cx="60" cy="170" r="110" fill="#04a5e5"/><path d="M0 130 C80 90 160 170 320 110 V180 H0Z" fill="#179299"/></svg>' }],
};

/** The specimen in each theme, the default first, named by the theme, and then in each of the legacy specimen directions, named by its axes, such as cool-blue-grotesque-bordered. */
export const specimens = [
  ...pageThemes.map(({ name }) => ({ name, snapshot: { ...specimen, content: { ...specimen.content, theme: { name } } } })),
  ...specimenDirections.map((direction) => ({
    name: [direction.ground, direction.accent, direction.type, direction.shape].join('-'),
    snapshot: { ...specimen, content: { ...specimen.content, direction } },
  })),
];

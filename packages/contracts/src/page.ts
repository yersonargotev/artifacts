/** One attribute of a page component: what it means, the values it takes when they are a fixed set, and whether the element needs it. */
export type PageComponentAttribute = { readonly description: string; readonly values?: readonly string[]; readonly required?: true };
export type PageComponent = { readonly description: string; readonly attributes: Readonly<Record<string, PageComponentAttribute>> };

export const pageTones = ['accent', 'ok', 'warn', 'bad'] as const;
/** The values of the common attributes tone, variant, size and span. A component that takes one of them takes these values, except the tone of note, which takes pageTones, and of callout, which takes pageCalloutTones. */
export const pageToneValues = ['neutral', ...pageTones] as const;
export const pageVariants = ['subtle', 'solid', 'outline'] as const;
export const pageSizes = ['sm', 'md', 'lg'] as const;
export const pageSpans = ['1', '2', '3'] as const;
/** The tones of a callout, each with its own icon. */
export const pageCalloutTones = ['info', 'ok', 'warn', 'bad', 'tip'] as const;
/** The colour tokens of the page's direction that an inline SVG may paint with, besides currentColor and none. */
export const pagePaints = ['fg', 'muted', 'accent', 'ok', 'warn', 'bad', 'line', 'surface', 'sunken', 'page'] as const;
export const pageChartTypes = ['bar', 'line', 'donut', 'area', 'stacked', 'scatter'] as const;
/** The chart types that draw several series; bar and donut draw one. */
export const pageMultiSeriesChartTypes = ['line', 'area', 'stacked', 'scatter'] as const;
/** The most series a chart tells apart, one colour each. */
export const pageChartSeriesLimit = 6;
/** The languages a code block highlights, each also named in any letter case or by an alias such as typescript, bash, sh or py. Any other `lang` shows the code as plain text. */
export const pageCodeLanguages = ['apache', 'cmake', 'cpp', 'css', 'diff', 'dockerfile', 'ejs', 'env', 'go', 'html', 'http', 'js', 'json', 'jsx', 'markdown', 'mermaid', 'nginx', 'php', 'plaintext', 'python', 'scheme', 'shell', 'sql', 'svelte', 'toml', 'ts', 'tsrx', 'tsx', 'vue', 'yaml'] as const;

const paint = (part: string): PageComponentAttribute => ({ description: `The colour of the ${part}: ${pagePaints.join(', ')}, currentColor or none.` });
const tone = (part: string, fallback = 'neutral') => ({ description: `The colour of ${part}; ${fallback} when absent.`, values: pageToneValues });
const variant = { description: 'The surface: subtle fills it with a soft tint of its tone, solid with the tone itself, and outline draws only a border in the tone. Without it, a plain raised surface.', values: pageVariants };
const span = { description: 'Inside <grid> or <columns>, how many columns the element takes. Narrow screens keep one column.', values: pageSpans };
const heading = (part: string): PageComponentAttribute => ({ description: `The ${part}'s title, shown as its heading rather than as a tooltip.` });

/**
 * The components a page composes with, besides plain HTML. Every element also takes id, title and lang.
 * The platform renders them on the server, so a page reads complete in every browser and in the app. In Chrome its own enhancement script adds table sorting and filtering, copying, chart tooltips, tabs and the current toc section.
 */
export const pageComponents = {
  stats: { description: 'A row of headline figures that wraps on narrow screens. Holds only <stat>.', attributes: {} },
  stat: { description: 'One headline figure inside <stats>. Its text is the label shown under the figure.', attributes: { value: { description: 'The figure as the reader sees it, such as 205 000 or 98,6 %.', required: true } } },
  pill: { description: 'A short inline status label, in a paragraph, a table cell or a row summary.', attributes: { tone: { description: 'The status colour; neutral when absent.', values: pageToneValues } } },
  note: { description: 'One consequential statement set apart by a coloured rule, not a box for ordinary paragraphs.', attributes: { tone: { description: 'The colour of the rule; accent when absent.', values: pageTones } } },
  panel: { description: 'A raised surface without structure that groups related content. Use <card> for a unit with a title and a state.', attributes: { variant, span } },
  card: {
    description: 'One unit with structure, such as a project, a ticket or a person: an optional image, an eyebrow, a title with a status pill, a metadata line and its content.',
    attributes: {
      title: { ...heading('card'), required: true },
      eyebrow: { description: 'A short line above the title, such as a category or an identifier.' },
      meta: { description: 'A muted line under the title, such as a date, an owner or a place.' },
      status: { description: 'A short state shown as a pill beside the title, such as En curso.' },
      tone: tone('the status pill and the surface'),
      href: { description: 'Makes the title a link: an http, https or mailto URL, or a #fragment.' },
      image: { description: 'The path of an attached image shown across the top of the card as decoration.' },
      variant,
      size: { description: 'How roomy the card is: sm, md or lg; md when absent.', values: pageSizes },
      span,
    },
  },
  steps: { description: 'A numbered sequence of steps along a vertical track. Holds only <step>.', attributes: {} },
  step: { description: 'One step inside <steps>. Its content explains the step.', attributes: { title: heading('step'), tone: tone('its number, such as ok for a finished step', 'accent') } },
  timeline: { description: 'Dated events in order along a vertical line. Holds only <event>.', attributes: {} },
  event: { description: 'One event inside <timeline>. Its content describes what happened.', attributes: { date: { description: 'When it happened, as the reader reads it, such as 14 dic 2026 or T3.', required: true }, title: heading('event'), tone: tone('its dot', 'accent') } },
  callout: {
    description: 'A block that stands out from the text with an icon, a title and a tinted surface, for a warning, a tip or context the reader must not miss. Use <note> for a single statement.',
    attributes: { tone: { description: 'Its colour and icon; info when absent.', values: pageCalloutTones }, title: heading('callout'), variant, span },
  },
  tabs: { description: 'Variants of the same content, such as one command per package manager. Holds only <tab>. In Chrome the platform turns them into tabs; without scripts every tab shows as a section titled by its label.', attributes: {} },
  tab: { description: 'One variant inside <tabs>.', attributes: { label: { description: 'The name of the tab, shown as its title.', required: true } } },
  meter: {
    description: 'A progress bar or a share with its label. Its text is the label, and the percentage shows beside it.',
    attributes: {
      value: { description: 'A plain number with a dot for decimals, such as 72 or 3.5.', required: true },
      max: { description: 'The value of a full bar, a number above zero; 100 when absent.' },
      tone: tone('the bar', 'accent'),
      size: { description: 'The thickness of the bar: sm, md or lg; md when absent.', values: pageSizes },
    },
  },
  tree: { description: 'A file tree or a hierarchy written as text, one entry per line, indented two spaces per level. An entry ending in / is a folder, and text after # is a muted note.', attributes: {} },
  compare: { description: 'Two versions side by side, such as before and after or option A against option B. Holds only <side>, and the sides stack on narrow screens.', attributes: {} },
  side: { description: 'One version inside <compare>.', attributes: { label: { description: 'The name of the version, such as Antes.', required: true }, tone: tone('its label and its top rule') } },
  toc: { description: 'A table of contents the platform builds from the page\'s <h2> headings, each a link to its section. Write it empty, as <toc></toc>.', attributes: {} },
  details: { description: 'An expandable block: its first child <summary> stays visible and the rest opens on click, without scripts. Alone it is a card; inside <rows> it is a row.', attributes: { open: { description: 'Present to start expanded.' } } },
  rows: { description: 'A list of expandable rows on one surface. Holds only <details>, each a row whose <summary> is the line that stays visible.', attributes: {} },
  table: { description: 'A data table on its own surface that scrolls sideways when it is wider than the screen. A cell holding only a number, such as 120 000 or 98,6 %, stays on one line with aligned figures.', attributes: {} },
  code: {
    description: 'Code. With filename, lines, highlight or diff, or a lang that names a code language or is not a language tag, it is a code block when it holds only text and stands among blocks: outside <p> and <pre>, with no text or inline element beside it except another such <code>. The platform highlights a code block in the colours of the theme and draws its file name, line numbers and marked lines. Its text is the code, with < written as &lt; and & as &amp;. Anywhere else, or with a lang such as en or pt-BR that is a language tag and names no code language and none of filename, lines, highlight or diff, it is inline code, which takes only id, title and lang as a language tag.',
    attributes: {
      lang: { description: `The language to highlight: ${pageCodeLanguages.join(', ')}, in any letter case, or an alias such as typescript, javascript, bash, sh, py, yml or md. A language tag such as en or pt-BR that names none of them keeps the code inline as the language of its text unless filename, lines, highlight or diff make it a block, and any other value, such as cobol, shows the code as plain text.` },
      filename: { description: 'A file name shown above the code, such as src/app.ts.' },
      lines: { description: 'Present to number the lines.' },
      highlight: { description: 'The lines to mark, as line numbers or ranges separated by commas, such as 3 or 2,4-6.' },
      diff: { description: 'Present to read the first character of each line as a diff marker: + for an added line, - for a removed one, and a space for an unchanged one. The block draws the marker beside the line.' },
    },
  },
  footer: { description: 'The closing note of the page or a section: sources, dates and credits in small muted text.', attributes: {} },
  columns: { description: 'One equal column per child, side by side; they stack into one column on narrow screens.', attributes: {} },
  sidebar: { description: 'Main content beside a narrower <aside> child, which takes the end side, or the start side when it comes first. They stack on narrow screens.', attributes: {} },
  grid: { description: 'Its children as cells, as many per row as fit at 240 px or more, and one per row on narrow screens.', attributes: {} },
  chart: {
    description: 'A chart the platform draws as SVG in the colours of the theme, with every value as text for screen readers. Holds only <data> for one series, or only <series> for several, each in its own colour with a legend.',
    attributes: {
      type: { description: 'bar draws one horizontal bar per value, line joins the values in order, donut shows each value as a share of their total, area fills under the line and stacks its series, stacked stacks each label\'s series in one horizontal bar, and scatter places each point at its x and value. line, area, stacked and scatter take up to six <series>; bar and donut draw one.', values: pageChartTypes, required: true },
      label: { description: 'What the chart shows, such as Gasto por día; it names the chart for screen readers.', required: true },
      unit: { description: 'Text shown after each value, such as COP or %.' },
    },
  },
  series: { description: 'One named series of a <chart>, holding its <data>. Series line up by the text of their <data>, so each series repeats the same labels.', attributes: { name: { description: 'The name the legend and the screen-reader table show for the series, such as Ingresos.', required: true } } },
  data: {
    description: 'One value of a <chart> or a <series>. Its text is the label, such as a day or a category; in a scatter chart it names the point.',
    attributes: {
      value: { description: 'A plain number with a dot for decimals and no grouping, such as 120000, -3 or 98.6. A donut, an area and a stacked bar count only values above zero.', required: true },
      x: { description: 'Only in a scatter chart, where every <data> takes it: the position along the horizontal axis, a plain number such as 3.5.' },
    },
  },
  svg: {
    description: `An inline diagram drawn with g, path, rect, circle, ellipse, line, polyline, polygon, text, title and desc. Paint takes a colour token (${pagePaints.join(', ')}), currentColor or none, so it follows the direction and the theme. It takes no links, images, foreignObject, style or data: URIs.`,
    attributes: {
      viewbox: { description: 'The drawing\'s coordinate box, such as 0 0 640 240; the diagram scales to fit the column.', required: true },
      'aria-label': { description: 'What the diagram shows, for screen readers.', required: true },
      width: { description: 'The widest the diagram is drawn, in pixels.' },
      height: { description: 'The height at that width, in pixels.' },
      fill: paint('shapes inside'),
      stroke: paint('outlines inside'),
      xmlns: { description: 'Optional; only http://www.w3.org/2000/svg.' },
    },
  },
} as const satisfies Record<string, PageComponent>;

export type PageComponentName = keyof typeof pageComponents;
export type PageChartType = typeof pageChartTypes[number];

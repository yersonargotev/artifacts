/** One attribute of a page component: what it means, the values it takes when they are a fixed set, and whether the element needs it. */
export type PageComponentAttribute = { readonly description: string; readonly values?: readonly string[]; readonly required?: true };
export type PageComponent = { readonly description: string; readonly attributes: Readonly<Record<string, PageComponentAttribute>> };

export const pageTones = ['accent', 'ok', 'warn', 'bad'] as const;
/** The colour tokens of the page's direction that an inline SVG may paint with, besides currentColor and none. */
export const pagePaints = ['fg', 'muted', 'accent', 'ok', 'warn', 'bad', 'line', 'surface', 'sunken', 'page'] as const;
export const pageChartTypes = ['bar', 'line', 'donut'] as const;
/** The languages a code block highlights, each also named in any letter case or by an alias such as typescript, bash, sh or py. Any other `lang` shows the code as plain text. */
export const pageCodeLanguages = ['apache', 'cmake', 'cpp', 'css', 'diff', 'dockerfile', 'ejs', 'env', 'go', 'html', 'http', 'js', 'json', 'jsx', 'markdown', 'mermaid', 'nginx', 'php', 'plaintext', 'python', 'scheme', 'shell', 'sql', 'svelte', 'toml', 'ts', 'tsrx', 'tsx', 'vue', 'yaml'] as const;

const paint = (part: string): PageComponentAttribute => ({ description: `The colour of the ${part}: ${pagePaints.join(', ')}, currentColor or none.` });

/**
 * The components a page composes with, besides plain HTML. Every element also takes id, title and lang.
 * The platform renders them without scripts, so a page reads the same in every browser and in the app; nothing filters or counts live.
 */
export const pageComponents = {
  stats: { description: 'A row of headline figures that wraps on narrow screens. Holds only <stat>.', attributes: {} },
  stat: { description: 'One headline figure inside <stats>. Its text is the label shown under the figure.', attributes: { value: { description: 'The figure as the reader sees it, such as 205 000 or 98,6 %.', required: true } } },
  pill: { description: 'A short inline status label, in a paragraph, a table cell or a row summary.', attributes: { tone: { description: 'The status colour; neutral when absent.', values: ['neutral', ...pageTones] } } },
  note: { description: 'One consequential statement set apart by a coloured rule, not a box for ordinary paragraphs.', attributes: { tone: { description: 'The colour of the rule; accent when absent.', values: pageTones } } },
  panel: { description: 'A raised surface that groups related content, such as one card of a <grid>.', attributes: {} },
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
    description: 'A chart the platform draws as SVG from its <data> children, in the colours of the direction, with every value as text for screen readers. Holds only <data>.',
    attributes: {
      type: { description: 'bar draws one horizontal bar per value, line joins the values in order, and donut shows each value as a share of their total.', values: pageChartTypes, required: true },
      label: { description: 'What the chart shows, such as Gasto por día; it names the chart for screen readers.', required: true },
      unit: { description: 'Text shown after each value, such as COP or %.' },
    },
  },
  data: { description: 'One value of a <chart>. Its text is the label, such as a day or a category.', attributes: { value: { description: 'A plain number with a dot for decimals and no grouping, such as 120000, -3 or 98.6. A donut counts only values above zero.', required: true } } },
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

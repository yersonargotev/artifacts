/** The message the panel posts to a framed document when the owner switches the theme. A design canvas forwards it to its boards. */
export const frameThemeMessage = 'artifacts:theme';

/** Runs inside a framed document that keeps its scripts, so the theme the parent posts switches the document without a reload. */
export const frameThemeListener = `addEventListener('message',function(e){var t=e.source===parent&&e.data&&e.data.type==='${frameThemeMessage}'&&e.data.theme;if(t==='dark'||t==='light')document.documentElement.dataset.theme=t})`;

/** Applies `declarations` when the panel sets `data-theme="dark"` on the root, or when no panel theme is set and the viewer's system is dark. */
export const darkRule = (declarations: string) => `@media(prefers-color-scheme:dark){:root:not([data-theme=light]){${declarations}}}:root[data-theme=dark]{${declarations}}`;

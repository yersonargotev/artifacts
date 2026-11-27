export const listStates = ['open', 'closed'] as const;
export type ListState = typeof listStates[number];
export const listCookie = 'panel_list';

/** Only a cookie that the toggle wrote closes the list; anything else renders it open. */
export const readListState = (cookie: string | undefined): ListState => cookie === 'closed' ? 'closed' : 'open';

export const listToggle: Record<ListState, { next: ListState; label: string }> = {
  open: { next: 'closed', label: 'Ocultar lista' },
  closed: { next: 'open', label: 'Mostrar lista' },
};

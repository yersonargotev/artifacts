export const listStates = ['pinned', 'rail'] as const;
export type ListState = typeof listStates[number];
export const listCookie = 'panel_list';

/** `closed` is what the toggle wrote before the rail, so it still reads as the rail; anything else, `open` included, renders the list pinned. */
export const readListState = (cookie: string | undefined): ListState => cookie === 'rail' || cookie === 'closed' ? 'rail' : 'pinned';

export const listToggle: Record<ListState, { next: ListState; label: string }> = {
  pinned: { next: 'rail', label: 'Contraer a riel' },
  rail: { next: 'pinned', label: 'Fijar lista' },
};

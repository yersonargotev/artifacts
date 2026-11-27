/** One link of an artifact or choice menu. `share` and `moveItems` let the share and move dialogs open from it, and without JavaScript the link follows its href. */
export type MenuLink = Readonly<{ label: string; href: string; current?: boolean; destructive?: boolean; moveItems?: string; share?: boolean }>;
/** An item that only a script can perform, so a menu without JavaScript leaves it out. Its page listens for clicks on `[data-menu-action]`. */
export type MenuAction = Readonly<{ label: string; action: 'fullscreen'; shortcut: string }>;
export type MenuEntry = MenuLink | MenuAction;
export const menuLinks = (entries: readonly MenuEntry[]): MenuLink[] => entries.filter((entry): entry is MenuLink => 'href' in entry);

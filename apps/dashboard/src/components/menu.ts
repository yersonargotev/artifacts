/**
 * One link of an artifact or choice menu. `moveItems` lets the move dialog open from it, and `themePicker` the Tema picker; without JavaScript the link follows its href.
 * `name` is an accessible name that starts with the label and adds context, such as the artifact's Tema beside the panel's own light and dark theme.
 */
export type MenuLink = Readonly<{ label: string; href: string; name?: string; current?: boolean; destructive?: boolean; moveItems?: string; themePicker?: true }>;
/** An item that only a script can perform, so a menu without JavaScript leaves it out. Its page listens for clicks on `[data-menu-action]`. */
export type MenuAction = Readonly<{ label: string; action: 'fullscreen'; shortcut: string }>;
export type MenuEntry = MenuLink | MenuAction;
export const menuLinks = (entries: readonly MenuEntry[]): MenuLink[] => entries.filter((entry): entry is MenuLink => 'href' in entry);

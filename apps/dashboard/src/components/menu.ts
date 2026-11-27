/** One link of an artifact or choice menu. `share` and `moveItems` let the share and move dialogs open from it, and without JavaScript the link follows its href. */
export type MenuLink = Readonly<{ label: string; href: string; current?: boolean; destructive?: boolean; moveItems?: string; share?: boolean }>;

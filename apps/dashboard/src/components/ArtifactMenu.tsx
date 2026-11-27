import { useId, useState } from 'react';
import { Button } from './ui/button.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu.tsx';
import type { MenuAction, MenuEntry, MenuLink } from './menu.ts';
import Icon from './Icon.tsx';

type Props = Readonly<{ label: string; title: string; revisionLabel: string; actions: string; className: string }>;

// The server renders the menu closed, so only the client decides whether fullscreen is offered.
const available = (entry: MenuEntry) => !('action' in entry) || (typeof document !== 'undefined' && document.fullscreenEnabled);

export default function ArtifactMenu({ label, title, revisionLabel, actions, className }: Props) {
  const id = useId();
  const [entries] = useState<readonly MenuEntry[]>(() => JSON.parse(actions));
  const action = ({ label, action, shortcut }: MenuAction) => <DropdownMenuItem key={action} data-menu-action={action} aria-keyshortcuts={shortcut.toUpperCase()}>{label}<kbd className="kbd artifact-menu-key" aria-hidden="true">{shortcut}</kbd></DropdownMenuItem>;
  const link = ({ label, href, moveItems, share, destructive }: MenuLink) => <DropdownMenuItem key={href} className={destructive ? 'destructive-menu-item' : undefined} render={<a href={href} data-share-trigger={share ? '' : undefined} data-share-return={share ? id : undefined} data-move-trigger={moveItems === undefined ? undefined : ''} data-move-items={moveItems} data-move-return={moveItems === undefined ? undefined : id} />} nativeButton={false}>{label}</DropdownMenuItem>;
  const item = (entry: MenuEntry) => 'action' in entry ? action(entry) : link(entry);
  const destructive = entries.filter((entry) => 'destructive' in entry && entry.destructive);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger id={id} render={<Button variant="ghost" size="icon" className={className} />} aria-label={label} title={label}>
        <Icon name="dots" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="artifact-menu">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="artifact-menu-heading"><span>{title}</span><span className="artifact-menu-revision">{revisionLabel}</span></DropdownMenuLabel>
          <DropdownMenuSeparator />
          {entries.filter((entry) => !destructive.includes(entry) && available(entry)).map(item)}
          {destructive.length > 0 && <><DropdownMenuSeparator />{destructive.map(item)}</>}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { useId, useState, useSyncExternalStore } from 'react';
import { Button } from './ui/button.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu.tsx';
import type { MenuAction, MenuEntry, MenuLink } from './menu.ts';
import Icon from './Icon.tsx';

/** `trigger` is `dots` for a ⋯ button named `label`, or `title` for a button that shows and is named by the title, with `label` as its tooltip. */
type Props = Readonly<{ label: string; title: string; revisionLabel: string; actions: string; className: string; trigger?: 'dots' | 'title' }>;

// The server renders the menu closed, so only the client decides whether fullscreen is offered.
const subscribe = () => () => {};

const available = (entry: MenuEntry) => !('action' in entry) || (typeof document !== 'undefined' && document.fullscreenEnabled);

export default function ArtifactMenu({ label, title, revisionLabel, actions, className, trigger = 'dots' }: Props) {
  const id = useId();
  const [entries] = useState<readonly MenuEntry[]>(() => JSON.parse(actions));
  // A title trigger is plain text until the menu can open, so a page without JavaScript shows no dead button.
  const interactive = useSyncExternalStore(subscribe, () => true, () => false);
  const action = ({ label, action, shortcut }: MenuAction) => <DropdownMenuItem key={action} data-menu-action={action} aria-keyshortcuts={shortcut.toUpperCase()}>{label}<kbd className="kbd artifact-menu-key" aria-hidden="true">{shortcut}</kbd></DropdownMenuItem>;
  const link = ({ label, href, name, moveItems, themePicker, destructive }: MenuLink) => <DropdownMenuItem key={href} className={destructive ? 'destructive-menu-item' : undefined} render={<a href={href} aria-label={name} data-move-trigger={moveItems === undefined ? undefined : ''} data-move-items={moveItems} data-move-return={moveItems === undefined ? undefined : id} data-theme-trigger={themePicker ? '' : undefined} data-theme-return={themePicker ? id : undefined} />} nativeButton={false}>{label}</DropdownMenuItem>;
  const item = (entry: MenuEntry) => 'action' in entry ? action(entry) : link(entry);
  const destructive = entries.filter((entry) => 'destructive' in entry && entry.destructive);
  if (trigger === 'title' && !interactive) return <span className={className}><span className="reader-title-text">{title}</span></span>;
  return (
    <DropdownMenu>
      {trigger === 'title'
        ? <DropdownMenuTrigger id={id} render={<Button variant="ghost" className={className} />} title={label}><span className="reader-title-text">{title}</span><Icon name="chevron-down" size={14} /></DropdownMenuTrigger>
        : <DropdownMenuTrigger id={id} render={<Button variant="ghost" size="icon" className={className} />} aria-label={label} title={label}><Icon name="dots" /></DropdownMenuTrigger>}
      <DropdownMenuContent align={trigger === 'title' ? 'start' : 'end'} className="artifact-menu">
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

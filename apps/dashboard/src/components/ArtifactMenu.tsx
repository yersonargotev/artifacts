import { useId, useState } from 'react';
import { Button } from './ui/button.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu.tsx';
import type { MenuLink } from './menu.ts';
import Icon from './Icon.tsx';

type Props = Readonly<{ label: string; title: string; revisionLabel: string; actions: string; className: string }>;

export default function ArtifactMenu({ label, title, revisionLabel, actions, className }: Props) {
  const id = useId();
  const [links] = useState<readonly MenuLink[]>(() => JSON.parse(actions));
  const item = ({ label, href, moveItems, share, destructive }: MenuLink) => <DropdownMenuItem key={href} className={destructive ? 'destructive-menu-item' : undefined} render={<a href={href} data-share-trigger={share ? '' : undefined} data-share-return={share ? id : undefined} data-move-trigger={moveItems === undefined ? undefined : ''} data-move-items={moveItems} data-move-return={moveItems === undefined ? undefined : id} />} nativeButton={false}>{label}</DropdownMenuItem>;
  const destructive = links.filter((link) => link.destructive);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger id={id} render={<Button variant="ghost" size="icon" className={className} />} aria-label={label}>
        <Icon name="dots" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="artifact-menu">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="artifact-menu-heading"><span>{title}</span><span className="artifact-menu-revision">{revisionLabel}</span></DropdownMenuLabel>
          <DropdownMenuSeparator />
          {links.filter((link) => !link.destructive).map(item)}
          {destructive.length > 0 && <><DropdownMenuSeparator />{destructive.map(item)}</>}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

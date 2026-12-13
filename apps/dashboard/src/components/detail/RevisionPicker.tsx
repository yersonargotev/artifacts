import { useState } from 'react';
import Icon from '../Icon.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu.tsx';

/** One revision the picker links to, newest first. */
export type RevisionChoice = Readonly<{ href: string; sequence: number; createdAt: string; date: string; published: boolean; head: boolean; selected: boolean }>;
/** `revision` switches the selected revision; `compare` picks the revision the selected one is compared with. */
type Props = Readonly<{ choices: string; purpose: 'revision' | 'compare' }>;

export default function RevisionPicker({ choices: encoded, purpose }: Props) {
  const [choices] = useState<RevisionChoice[]>(() => JSON.parse(encoded));
  const selected = choices.find((choice) => choice.selected);
  const caption = purpose === 'compare' ? (selected ? `Comparar con revisión ${selected.sequence}` : 'Elegir con qué comparar') : `Revisión ${selected?.sequence ?? ''}`;
  const tags = (choice: RevisionChoice) => <>{choice.head && <span className="revision-tag">Más reciente</span>}{choice.published && <span className="revision-tag" data-published="">Publicada</span>}</>;
  return <DropdownMenu>
    <DropdownMenuTrigger className="revision-trigger" title={purpose === 'compare' ? 'Elegir la revisión con la que comparar' : 'Cambiar de revisión'}>
      <Icon name="history" size={15} /><span className="revision-caption">{caption}</span>{selected && purpose === 'revision' && tags(selected)}<Icon name="chevron-down" size={14} />
    </DropdownMenuTrigger>
    <DropdownMenuContent className="revision-menu" sideOffset={6}>
      {choices.map((choice) => <DropdownMenuItem key={choice.href} className="revision-item" data-selected={choice.selected ? '' : undefined} nativeButton={false} render={<a href={choice.href} aria-current={choice.selected ? 'true' : undefined} />}>
        <span className="revision-line"><b>Revisión {choice.sequence}</b>{tags(choice)}</span>
        <time className="revision-date" dateTime={choice.createdAt}>{choice.date}</time>
        <span className="revision-check">{choice.selected && <Icon name="circle-check" size={16} />}</span>
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}

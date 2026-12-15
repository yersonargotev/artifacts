import { useLayoutEffect, useRef, useState } from 'react';
import type { ThemeView } from '../../theme-picker.ts';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog.tsx';
import { ThemeForm } from './ThemeForm.tsx';

type Opening = { id: number; href: string; trigger: HTMLElement; fallback: HTMLElement | null; view?: ThemeView; failed?: boolean };

/** Opens the Tema picker in place from a `data-theme-trigger` link. It loads the view the link's page renders, so a choice posts the same form either way. */
export default function ThemeDialog() {
  const [opening, setOpening] = useState<Opening | null>(null);
  const [open, setOpen] = useState(false);
  const sequence = useRef(0);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const capture = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const trigger = event.target.closest<HTMLAnchorElement>('a[data-theme-trigger]');
      if (!trigger || (trigger.target && trigger.target !== '_self')) return;
      const url = new URL(trigger.href, location.href);
      if (url.origin !== location.origin || !/^\/artifacts\/[^/]+\/theme$/.test(url.pathname)) return;
      event.preventDefault();
      const id = ++sequence.current;
      const base: Opening = { id, href: `${url.pathname}${url.search}`, trigger, fallback: document.getElementById(trigger.dataset.themeReturn ?? '') };
      setOpening(base);
      setOpen(true);
      void fetch(base.href, { headers: { accept: 'application/json' } })
        .then((response) => response.ok ? response.json() as Promise<ThemeView> : Promise.reject(new Error(String(response.status))))
        .then((view) => ({ ...base, view }), () => ({ ...base, failed: true }))
        .then((loaded) => setOpening((current) => current?.id === id ? loaded : current));
    };
    document.addEventListener('click', capture, true);
    return () => document.removeEventListener('click', capture, true);
  }, []);
  useLayoutEffect(() => {
    const root = content.current;
    if (open && opening?.view && root && (document.activeElement === root || !root.contains(document.activeElement))) (root.querySelector<HTMLElement>('.theme-list [aria-current=true]') ?? root.querySelector<HTMLElement>('.theme-list button'))?.focus();
  }, [open, opening?.id, Boolean(opening?.view)]);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogContent ref={content} className="theme-dialog" initialFocus={() => content.current?.querySelector<HTMLElement>('.theme-list [aria-current=true]') ?? content.current ?? false} finalFocus={() => opening?.trigger.isConnected ? opening.trigger : opening?.fallback ?? false}>
      <DialogTitle>Tema</DialogTitle>
      <DialogDescription>Cada elección crea una revisión nueva que solo cambia el tema.</DialogDescription>
      {opening?.view ? <>
        <p className="move-title">{opening.view.title} · Revisión {opening.view.sequence}</p>
        <ThemeForm key={opening.id} view={opening.view} cancel={<DialogClose type="button" className="secondary">Cancelar</DialogClose>} onUnchanged={() => setOpen(false)} />
      </> : opening?.failed ? <div role="alert">
        <p>No pudimos cargar el tema actual.</p>
        <div className="move-actions"><a className="button secondary" href={opening.href}>Abrir la página del tema</a><DialogClose type="button" className="secondary">Cancelar</DialogClose></div>
      </div> : <p role="status">Cargando tema…</p>}
    </DialogContent>
  </Dialog>;
}

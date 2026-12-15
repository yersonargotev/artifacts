import type { ReactNode, SubmitEvent } from 'react';
import type { ThemeView } from '../../theme-picker.ts';
import Icon from '../Icon.tsx';

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/**
 * One native form whose options are submit buttons, so a choice posts without JavaScript. Each list marks the revision's value with a check and `aria-current`.
 * `onUnchanged` lets the dialog close on the current value instead of posting a choice that writes nothing.
 */
export function ThemeForm({ view, cancel, onUnchanged }: { view: ThemeView; cancel?: ReactNode; onUnchanged?: () => void }) {
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    const submitter = event.nativeEvent.submitter;
    if (!onUnchanged || submitter?.getAttribute('aria-current') !== 'true') return;
    event.preventDefault();
    onUnchanged();
  };
  return <form className="move-form theme-form" method="post" action={view.action} onSubmit={submit}>
    <input type="hidden" name="requestId" value={view.requestId} />
    <input type="hidden" name="expectedRevisionId" value={view.expectedRevisionId} />
    <input type="hidden" name="return" value={view.returnPath} />
    {view.legacy && <p className="field-help">Este artefacto usa un aspecto heredado. Elegir un tema lo reemplaza.</p>}
    {view.groups.map((group) => <fieldset key={group.axis} className="theme-group">
      <legend>{group.label}</legend>
      <div className="move-list theme-list">
        {group.options.map((option) => <button key={option.value} type="submit" name={group.axis} value={option.value} aria-current={option.current ? 'true' : undefined}>
          <span className="move-option-name">{capitalize(option.value)}</span>
          {option.fallback && <span className="move-option-current">Por defecto</span>}
          <span className="move-option-check">{option.current && <Icon name="circle-check" size={16} />}</span>
        </button>)}
      </div>
    </fieldset>)}
    <div className="move-actions">{cancel ?? <a className="button secondary" href={view.returnPath}>Cancelar</a>}</div>
  </form>;
}

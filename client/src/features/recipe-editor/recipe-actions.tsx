import { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, api } from '../../api';
import type { RecipeEditorGateway, RecipeSummary } from '../../api';
import { FormError } from '../../ui/forms';
import { useNotification } from '../../ui/notifications';
import { useSession } from '../session';

export function RecipeActions({ recipe, onDeleted, gateway = api }: {
  recipe: Pick<RecipeSummary, 'id' | 'title' | 'isOwner'>;
  onDeleted?: () => void;
  gateway?: RecipeEditorGateway;
}) {
  const { expire, status } = useSession();
  const notify = useNotification();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  if (status !== 'authenticated' || !recipe.isOwner) return null;

  function show() {
    setFailure('');
    dialog.current?.showModal();
    cancel.current?.focus();
  }

  function dismiss() {
    dialog.current?.close();
    trigger.current?.focus();
  }

  async function remove() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailure('');
    try {
      await gateway.deleteRecipe(recipe.id);
      dismiss();
      notify('Рецепт удалён.');
      onDeleted?.();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        dismiss();
        expire();
        notify('Сессия истекла. Войдите снова.', 'error');
      } else {
        setFailure(error instanceof ApiError ? error.message : 'Не удалось удалить рецепт. Попробуйте ещё раз.');
        cancel.current?.focus();
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="vk-actions vk-tile-actions">
      <Link to={`/recipes/${recipe.id}/edit`} className="vk-link">Изменить</Link>
      <button ref={trigger} className="vk-link vk-delete-link" type="button" onClick={show}
        aria-label={`Удалить рецепт «${recipe.title}»`}>Удалить</button>
      <dialog className="vk-dialog" ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId}
        onCancel={event => {
          event.preventDefault();
          if (!running.current) dismiss();
        }}>
        <div className="vk-dialog-symbol" aria-hidden="true">!</div>
        <h2 id={titleId}>Удалить рецепт?</h2>
        <p id={descriptionId}>«{recipe.title}» исчезнет из каталога и из избранного пользователей.</p>
        <FormError>{failure}</FormError>
        <div className="vk-actions">
          <button ref={cancel} type="button" className="vk-button" disabled={busy} onClick={dismiss}>Отмена</button>
          <button type="button" className="vk-button vk-danger" disabled={busy} onClick={() => void remove()}>
            {busy ? 'Удаляем…' : 'Удалить рецепт'}
          </button>
        </div>
      </dialog>
    </div>
  );
}

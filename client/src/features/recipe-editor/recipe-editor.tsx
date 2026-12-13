import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../../api';
import type { Category, RecipeDetail, RecipeEditorGateway } from '../../api';
import { focusInvalid, FormError, formFailure, InputField, SelectField, TextAreaField } from '../../ui/forms';
import type { FormErrors } from '../../ui/forms';
import { useNotification } from '../../ui/notifications';
import { useSession } from '../session';
import { makeDraft, validateDraft } from './draft';
import type { Draft } from './draft';
import { PhotoField, photoError } from './photo-field';
import { ProductLookup } from './product-lookup';
import { RecipeGeneration } from './recipe-generation';

type EditorState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string; retry: boolean }
  | { kind: 'ready'; categories: Category[]; recipe?: RecipeDetail };

export function RecipeEditorPage({ gateway = api }: { gateway?: RecipeEditorGateway }) {
  const { id } = useParams();
  return <Editor key={id ?? 'new'} id={id} gateway={gateway} />;
}

function Editor({ id, gateway }: { id?: string; gateway: RecipeEditorGateway }) {
  const { expire } = useSession();
  const [state, setState] = useState<EditorState>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);
  const routeTitle = id ? 'Редактирование рецепта' : 'Новый рецепт';
  const back = id ? `/recipes/${id}` : '/cabinet/my';

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setState({ kind: 'loading' });
    if (id && (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647)) {
      setState({ kind: 'error', message: 'Рецепт не найден.', retry: false });
      return () => controller.abort();
    }

    void Promise.all([
      gateway.listCategories(signal),
      id ? gateway.getRecipe(Number(id), signal) : undefined,
    ]).then(([categories, recipe]) => {
      if (signal.aborted) return;
      if (recipe && !recipe.isOwner) {
        setState({ kind: 'error', message: 'Редактировать рецепт может только его автор.', retry: false });
      } else {
        setState({ kind: 'ready', categories, recipe });
      }
    }).catch((error: unknown) => {
      if (signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        expire();
        return;
      }
      const missing = error instanceof ApiError && error.status === 404;
      setState({
        kind: 'error',
        message: missing ? 'Рецепт не найден.' : 'Не удалось загрузить форму. Попробуйте ещё раз.',
        retry: !missing,
      });
    });

    return () => controller.abort();
  }, [expire, gateway, id, retry]);

  return (
    <main className="vk-wrap">
      <div className="vk-breadcrumb"><Link className="vk-link" to={back}>{id ? 'К рецепту' : 'Мои рецепты'}</Link></div>
      <div className="vk-page-head">
        <h1>{routeTitle}</h1>
      </div>
      {state.kind === 'loading' && <p role="status">Загружаем форму…</p>}
      {state.kind === 'error' && <section className="vk-panel vk-message" role="alert">
        <p>{state.message}</p>
        {state.retry && <button className="vk-button" type="button" onClick={() => setRetry(value => value + 1)}>Повторить</button>}
      </section>}
      {state.kind === 'ready' && (
        <RecipeForm gateway={gateway} recipe={state.recipe} categories={state.categories} cancelPath={back} />
      )}
    </main>
  );
}

export function RecipeForm({ recipe, categories, gateway = api, cancelPath }: {
  recipe?: RecipeDetail;
  categories: Category[];
  gateway?: RecipeEditorGateway;
  cancelPath: string;
}) {
  const navigate = useNavigate();
  const notify = useNotification();
  const [draft, setDraft] = useState(() => makeDraft(recipe));
  const [photo, setPhoto] = useState<File | null>();
  const [errors, setErrors] = useState<FormErrors>({});
  const [errorMessage, setErrorMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const mounted = useRef(true);
  const nextRow = useRef(Math.max(draft.ingredients.length, draft.steps.length));

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function changeField<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    setErrors(current => ({ ...current, [key]: '' }));
  }

  function changeRows<K extends 'ingredients' | 'steps'>(key: K, rows: Draft[K]) {
    setDraft(current => ({ ...current, [key]: rows }));
    setErrors(current => Object.fromEntries(Object.entries(current).filter(([field]) => !field.startsWith(key))));
  }

  function addIngredient() {
    changeRows('ingredients', [...draft.ingredients, { key: nextRow.current++, name: '', quantity: '' }]);
  }

  const emptyIngredient = draft.ingredients.find(row => !row.name.trim() && !row.quantity.trim());
  const hasDraft = Boolean(draft.title.trim() || draft.description.trim() || draft.cookingTime ||
    draft.ingredients.some(row => row.name.trim() || row.quantity.trim()) || draft.steps.some(row => row.instruction.trim()));

  function useProduct(name: string) {
    const productName = Array.from(name).slice(0, 100).join('').trim();
    if (emptyIngredient) {
      changeRows('ingredients', draft.ingredients.map(row => row === emptyIngredient ? { ...row, name: productName } : row));
    } else if (draft.ingredients.length < 50) {
      changeRows('ingredients', [...draft.ingredients, { key: nextRow.current++, name: productName, quantity: '' }]);
    }
  }

  function addStep() {
    changeRows('steps', [...draft.steps, { key: nextRow.current++, instruction: '' }]);
  }

  function changePhoto(value: File | null | undefined) {
    setPhoto(value);
    setErrors(current => ({ ...current, photo: value ? photoError(value) : '' }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const form = event.currentTarget;
    const { errors: validation, input } = validateDraft(draft);
    const invalidPhoto = photo ? photoError(photo) : '';
    if (invalidPhoto) validation.photo = invalidPhoto;
    setErrors(validation);
    setErrorMessage('');
    if (Object.keys(validation).length) {
      setErrorMessage('Проверьте выделенные поля.');
      focusInvalid(form);
      return;
    }

    saving.current = true;
    setBusy(true);
    try {
      const details = photo === null ? { ...input, removePhoto: true } : input;
      const saved = await (recipe
        ? gateway.replaceRecipe(recipe.id, details, photo ?? undefined)
        : gateway.createRecipe(details, photo ?? undefined));
      if (!mounted.current) return;
      notify(recipe ? 'Рецепт обновлён.' : 'Рецепт опубликован.');
      navigate(`/recipes/${saved.id}`);
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 401) {
        setErrorMessage('Сессия истекла. Откройте вход в новой вкладке, чтобы сохранить введённые данные.');
        return;
      }
      const result = formFailure(error, 'Не удалось сохранить рецепт. Попробуйте ещё раз.');
      setErrors(result.fields);
      setErrorMessage(result.message);
      focusInvalid(form);
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <form className="vk-recipe-form" noValidate onSubmit={submit} aria-busy={busy}>
      <FormError>{errorMessage}</FormError>
      <section className="vk-panel" aria-labelledby="recipe-basics">
        <h2 id="recipe-basics">О блюде</h2>
        <div className="vk-form-grid">
          <InputField label="Название" name="title" value={draft.title} error={errors.title} placeholder="Например, тыквенный суп"
            onChange={event => changeField('title', event.target.value)} required />
          <SelectField label="Категория" name="categoryId" value={draft.categoryId} error={errors.categoryId}
            onChange={event => changeField('categoryId', event.target.value)} required>
            <option value="">Выберите категорию</option>
            {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
          </SelectField>
          <InputField label="Время, мин." name="cookingTime" type="number" inputMode="numeric" min={1} max={1440} placeholder="35"
            value={draft.cookingTime} error={errors.cookingTime} onChange={event => changeField('cookingTime', event.target.value)} required />
          <InputField label="Порции" name="servings" type="number" inputMode="numeric" min={1} max={50}
            value={draft.servings} error={errors.servings} onChange={event => changeField('servings', event.target.value)} required />
          <TextAreaField label="Описание" name="description" placeholder="Коротко о блюде" hint="Необязательно."
            value={draft.description} error={errors.description} onChange={event => changeField('description', event.target.value)} wide />
          <PhotoField imageUrl={recipe?.imageUrl} value={photo} error={errors.photo}
            disabled={busy} onChange={changePhoto} />
        </div>
        {!recipe && <RecipeGeneration categoryId={Number(draft.categoryId)} servings={Number(draft.servings)}
          disabled={busy} hasDraft={hasDraft} onUse={generated => {
            const draft = makeDraft(generated);
            nextRow.current = Math.max(draft.ingredients.length, draft.steps.length);
            setDraft(draft);
            setErrors(photo && photoError(photo) ? { photo: photoError(photo) } : {});
            setErrorMessage('');
          }} />}
      </section>
      <section className="vk-panel" aria-labelledby="recipe-ingredients">
        <h2 id="recipe-ingredients">Ингредиенты</h2>
        <FormError>{errors.ingredients}</FormError>
        <div className="vk-rows">
          {draft.ingredients.map((row, index) => (
            <div className="vk-ingredient-row" key={row.key}>
              <InputField label="Ингредиент" name={`ingredients[${index}].name`} value={row.name}
                error={errors[`ingredients[${index}].name`]}
                onChange={event => changeRows('ingredients', draft.ingredients.map(item => item.key === row.key
                  ? { ...item, name: event.target.value } : item))}
                placeholder="Например, тыква" required />
              <InputField label="Количество" name={`ingredients[${index}].quantity`} value={row.quantity}
                error={errors[`ingredients[${index}].quantity`]}
                onChange={event => changeRows('ingredients', draft.ingredients.map(item => item.key === row.key
                  ? { ...item, quantity: event.target.value } : item))}
                placeholder="600 г" required />
              <button type="button" className="vk-button vk-row-remove" aria-label={`Удалить ингредиент ${index + 1}`}
                disabled={draft.ingredients.length === 1}
                onClick={() => changeRows('ingredients', draft.ingredients.filter(item => item.key !== row.key))}>×</button>
            </div>
          ))}
        </div>
        <button type="button" className="vk-button" disabled={draft.ingredients.length >= 50} onClick={addIngredient}>+ Добавить ингредиент</button>
        <ProductLookup disabled={busy || (!emptyIngredient && draft.ingredients.length >= 50)} onUse={useProduct} />
      </section>
      <section className="vk-panel" aria-labelledby="recipe-steps">
        <h2 id="recipe-steps">Шаги приготовления</h2>
        <FormError>{errors.steps}</FormError>
        <div className="vk-rows">
          {draft.steps.map((row, index) => (
            <div className="vk-step-row" key={row.key}>
              <span className="vk-step-number" aria-hidden="true">{index + 1}</span>
              <TextAreaField label={`Шаг ${index + 1}`} name={`steps[${index}].instruction`} value={row.instruction}
                error={errors[`steps[${index}].instruction`]}
                onChange={event => changeRows('steps', draft.steps.map(item => item.key === row.key
                  ? { ...item, instruction: event.target.value } : item))}
                placeholder="Опишите действие" required />
              <button type="button" className="vk-button vk-row-remove" aria-label={`Удалить шаг ${index + 1}`}
                disabled={draft.steps.length === 1}
                onClick={() => changeRows('steps', draft.steps.filter(item => item.key !== row.key))}>×</button>
            </div>
          ))}
        </div>
        <button type="button" className="vk-button" disabled={draft.steps.length >= 30} onClick={addStep}>+ Добавить шаг</button>
      </section>
      <div className="vk-actions">
        <button type="submit" className="vk-button vk-primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить рецепт'}</button>
        <Link className="vk-button" to={cancelPath}>Отмена</Link>
      </div>
    </form>
  );
}

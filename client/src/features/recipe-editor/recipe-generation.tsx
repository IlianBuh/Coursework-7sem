import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type RecipeInput } from '../../api';
import { FormError, TextAreaField } from '../../ui/forms';

type Props = {
  categoryId: number;
  servings: number;
  disabled: boolean;
  hasDraft: boolean;
  onUse: (recipe: RecipeInput) => void;
};

export function RecipeGeneration({ categoryId, servings, disabled, hasDraft, onUse }: Props) {
  const [ingredients, setIngredients] = useState('');
  const [preview, setPreview] = useState<RecipeInput | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState(false);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), []);

  async function generate() {
    if (active.current || disabled) return;
    setError('');
    setApplied(false);
    setPreview(null);
    const names = ingredients.split(/[,\n]+/).map(name => name.trim()).filter(Boolean);
    if (!categoryId || !Number.isInteger(servings) || servings < 1 || servings > 50) {
      setError('В разделе «О блюде» укажите категорию и число порций от 1 до 50.');
      return;
    }
    if (names.length < 1 || names.length > 12 || names.some(name => name.length > 50)) {
      setError('Перечислите от 1 до 12 продуктов названиями до 50 символов.');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const recipe = await api.generateRecipe({ ingredients: names, categoryId, servings }, controller.signal);
      if (!controller.signal.aborted) setPreview(recipe);
    } catch (error) {
      if (!controller.signal.aborted) {
        setError(error instanceof ApiError
          ? error.fields[0]?.message ?? error.message
          : 'Не удалось создать черновик. Попробуйте ещё раз.');
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const matchesForm = preview?.categoryId === categoryId && preview.servings === servings;

  return <details className="vk-recipe-generation">
    <summary className="vk-link">Сгенерировать рецепт с ИИ</summary>
    <TextAreaField label="Продукты для генерации" name="aiIngredients" value={ingredients} maxLength={624}
      disabled={disabled || busy} placeholder="Например, курица, рис, морковь"
      hint="До 12 названий через запятую. В сервис ИИ передаются продукты, категория и число порций. Указывайте только продукты."
      onChange={event => {
        setIngredients(event.target.value);
        setPreview(null);
        setApplied(false);
        setError('');
      }} />
    <div className="vk-actions">
      <button type="button" className="vk-button" disabled={disabled || busy} onClick={() => void generate()}>
        {busy ? 'Готовим черновик…' : 'Создать черновик'}
      </button>
    </div>
    {busy && <p role="status">Идёт генерация рецепта.</p>}
    {error && <FormError>{error}</FormError>}
    {applied && <p role="status">Черновик добавлен в форму.</p>}
    {preview && <section className="vk-generation-preview" aria-label="Черновик от ИИ">
      <h3>{preview.title}</h3>
      <p>{preview.cookingTime} мин. · Порций: {preview.servings}</p>
      {preview.description && <p>{preview.description}</p>}
      <ul>{preview.ingredients.map(item => <li key={item.name}>{item.name} — {item.quantity}</li>)}</ul>
      <ol>{preview.steps.map((item, index) => <li key={index}>{item.instruction}</li>)}</ol>
      <p>Проверьте состав, количества и способ приготовления перед использованием.</p>
      {!matchesForm && <p>Категория или число порций изменились. Создайте новый черновик.</p>}
      <button type="button" className="vk-button" disabled={disabled || !matchesForm} onClick={() => {
        onUse(preview);
        setApplied(true);
        setPreview(null);
      }}>{hasDraft ? 'Заменить поля черновика' : 'Перенести рецепт в форму'}</button>
    </section>}
  </details>;
}

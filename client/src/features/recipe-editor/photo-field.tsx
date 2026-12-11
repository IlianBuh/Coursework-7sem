import { useEffect, useId, useRef, useState } from 'react';
import { RecipeImage } from '../../ui/recipe-card';

const types = ['image/jpeg', 'image/png', 'image/webp'];

export function photoError(file: File): string {
  if (!file.size) return 'Файл пуст. Выберите другую фотографию.';
  if (file.size > 5 * 1024 * 1024) return 'Фото должно занимать до 5 МБ.';
  if (file.type && !types.includes(file.type)) return 'Выберите изображение JPEG, PNG или WebP.';
  return '';
}

export function PhotoField({ imageUrl, value, error, disabled, onChange }: {
  imageUrl?: string | null;
  value: File | null | undefined;
  error?: string;
  disabled: boolean;
  onChange: (value: File | null | undefined) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ file: File; url: string }>();

  useEffect(() => {
    if (!value || photoError(value)) return;
    const url = URL.createObjectURL(value);
    setPreview({ file: value, url });
    return () => URL.revokeObjectURL(url);
  }, [value]);

  const previewUrl = value === undefined ? imageUrl : preview?.file === value ? preview?.url : null;

  return (
    <div className="vk-wide-field vk-recipe-photo">
      <label className="vk-label" htmlFor={id}>Фото блюда</label>
      <input id={id} ref={input} name="photo" type="file" className="vk-field" accept={types.join(',')}
        disabled={disabled} aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          if (file) onChange(file);
        }} />
      <p className="vk-caption" id={`${id}-hint`}>Необязательно. Один файл JPEG, PNG или WebP до 5 МБ.</p>
      {error && <p className="vk-error" id={`${id}-error`}>{error}</p>}
      {previewUrl && <div className="vk-recipe-photo-preview"><RecipeImage imageUrl={previewUrl} alt="Фото блюда" /></div>}
      {value && <button type="button" className="vk-link" disabled={disabled} onClick={() => {
        if (input.current) input.current.value = '';
        onChange(undefined);
        input.current?.focus();
      }}>Убрать выбранный файл</button>}
      {value === undefined && imageUrl && <button type="button" className="vk-link vk-delete-link"
        disabled={disabled} onClick={() => { onChange(null); input.current?.focus(); }}>Удалить фото</button>}
      {value === null && <div className="vk-actions">
        <p className="vk-caption">Фото будет удалено при сохранении.</p>
        <button type="button" className="vk-link" disabled={disabled}
          onClick={() => { onChange(undefined); input.current?.focus(); }}>Оставить фото</button>
      </div>}
    </div>
  );
}

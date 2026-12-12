import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type ExternalProduct } from '../../api';
import { FormError, InputField } from '../../ui/forms';

type Lookup =
  | { kind: 'idle' | 'loading' | 'missing' }
  | { kind: 'error'; message: string; invalid: boolean }
  | { kind: 'found'; product: ExternalProduct };

export function ProductLookup({ disabled, onUse }: { disabled: boolean; onUse: (name: string) => void }) {
  const [barcode, setBarcode] = useState('');
  const [result, setResult] = useState<Lookup>({ kind: 'idle' });
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), []);

  async function search() {
    if (active.current || disabled) return;
    const code = barcode.trim();
    if (!/^(?:[0-9]{8}|[0-9]{12,14})$/.test(code)) {
      setResult({ kind: 'error', message: 'Введите 8, 12, 13 или 14 цифр штрихкода.', invalid: true });
      return;
    }

    const controller = new AbortController();
    active.current = controller;
    setResult({ kind: 'loading' });
    try {
      const product = await api.lookupProduct(code, controller.signal);
      if (!controller.signal.aborted) setResult(product ? { kind: 'found', product } : { kind: 'missing' });
    } catch (error) {
      if (!controller.signal.aborted) setResult({
        kind: 'error',
        message: error instanceof ApiError ? error.message : 'Поиск недоступен. Название можно ввести вручную.',
        invalid: false,
      });
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  return <details className="vk-product-lookup">
    <summary className="vk-link">Найти продукт по штрихкоду</summary>
    <div className="vk-actions">
      <InputField label="Штрихкод" name="product-barcode" inputMode="numeric" autoComplete="off" maxLength={14}
        value={barcode} disabled={disabled}
        error={result.kind === 'error' && result.invalid ? result.message : undefined}
        onChange={event => {
          active.current?.abort();
          active.current = null;
          setBarcode(event.target.value);
          setResult({ kind: 'idle' });
        }}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void search();
        }} />
      <button className="vk-button" type="button" disabled={disabled || result.kind === 'loading'}
        onClick={() => void search()}>{result.kind === 'loading' ? 'Идёт поиск…' : 'Найти продукт'}</button>
    </div>
    {result.kind === 'error' && !result.invalid && <FormError>{result.message}</FormError>}
    {result.kind === 'missing' && <p role="status">Продукт не найден. Введите название вручную.</p>}
    {result.kind === 'found' && <div className="vk-product-result">
      <p role="status">{result.product.name}</p>
      <div className="vk-actions">
        <button className="vk-button" type="button" disabled={disabled} onClick={() => {
          onUse(result.product.name);
          setResult({ kind: 'idle' });
          setBarcode('');
        }}>Добавить в ингредиенты</button>
        <a className="vk-link" href={result.product.url} target="_blank" rel="noreferrer">Open Food Facts</a>
      </div>
    </div>}
  </details>;
}

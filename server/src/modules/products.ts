import { Router } from 'express';
import { AppError, validationFailed } from '../platform/errors.js';
import type { ProductLookup } from '../platform/openapi.generated.js';
import type { SessionAccess } from '../platform/session.js';

const barcodePattern = /^(?:[0-9]{8}|[0-9]{12,14})$/;
const unavailable = () => new AppError(503, 'PRODUCT_SOURCE_UNAVAILABLE',
  'Справочник продуктов временно недоступен. Введите название вручную или повторите поиск позже.');

export function productsRouter(sessions: SessionAccess, transport: typeof fetch = fetch): Router {
  const router = Router();
  let requests: number[] = [];

  router.get('/products/:barcode', sessions.required, async (req, res) => {
    const barcode = req.params.barcode;
    if (typeof barcode !== 'string' || !barcodePattern.test(barcode)) {
      throw validationFailed([{ path: 'barcode', message: 'Введите 8, 12, 13 или 14 цифр штрихкода.' }]);
    }

    const now = Date.now();
    requests = requests.filter(time => now - time < 60_000);
    if (requests.length >= 12) {
      res.set('Retry-After', String(Math.ceil((requests[0]! + 60_000 - now) / 1000)));
      throw new AppError(429, 'PRODUCT_LOOKUP_LIMIT', 'Слишком много запросов. Повторите поиск позже.');
    }
    requests.push(now);

    const url = new URL('https://world.openfoodfacts.org/api/v2/product/' + barcode);
    url.searchParams.set('fields', 'product_name_ru,product_name');
    let data: { status?: number; product?: { product_name_ru?: unknown; product_name?: unknown } };
    try {
      const response = await transport(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'Vkusnyashka/1.0 (https://github.com/IlianBuh/Coursework-7sem)' },
        signal: AbortSignal.timeout(4500),
      });
      if (response.status === 404) {
        await response.body?.cancel();
        res.json({ product: null } satisfies ProductLookup);
        return;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw unavailable();
      }
      data = await response.json();
      if (!data || (data.status !== 0 && data.status !== 1)) throw unavailable();
    } catch {
      throw unavailable();
    }

    const name = data.status === 1
      ? [data.product?.product_name_ru, data.product?.product_name]
        .find((value): value is string => typeof value === 'string' && value.trim().length > 0)?.trim()
      : undefined;
    res.json({
      product: name ? { barcode, name, url: 'https://world.openfoodfacts.org/product/' + barcode } : null,
    } satisfies ProductLookup);
  });
  return router;
}

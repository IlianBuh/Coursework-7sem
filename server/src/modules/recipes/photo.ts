import express, { type Request, type RequestHandler } from 'express';
import { invalidRequest, parseRecipeInput, validationFailed } from '../../platform/contracts.js';
import { AppError } from '../../platform/errors.js';
import { jsonBody } from '../../platform/http.js';
import type { RecipeInput } from '../../platform/openapi.generated.js';

const photoLimit = 5 * 1024 * 1024;
const parseMultipart = express.raw({ type: 'multipart/form-data', limit: photoLimit + 256 * 1024, inflate: false });

export type RecipePhoto = { contentType: 'image/jpeg' | 'image/png' | 'image/webp'; data: Buffer };

export const recipeBody: RequestHandler = (req, res, next) => {
  if (req.is('multipart/form-data')) return parseMultipart(req, res, next);
  return jsonBody(req, res, next);
};

const pngStart = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex');

function imageType(data: Buffer): RecipePhoto['contentType'] | undefined {
  if (data.length >= 45 && data.subarray(0, pngStart.length).equals(pngStart) &&
      data.subarray(-pngEnd.length).equals(pngEnd) && data.readUInt32BE(16) > 0 && data.readUInt32BE(20) > 0) {
    return 'image/png';
  }
  if (data.length >= 24 && data[0] === 255 && data[1] === 216 && data[2] === 255 &&
      data.at(-2) === 255 && data.at(-1) === 217) {
    return 'image/jpeg';
  }
  if (data.length >= 20 && data.toString('ascii', 0, 4) === 'RIFF' && data.readUInt32LE(4) === data.length - 8 &&
      data.toString('ascii', 8, 12) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(data.toString('ascii', 12, 16))) {
    return 'image/webp';
  }
}

export async function parseRecipeRequest(req: Request): Promise<{ input: RecipeInput; photo?: RecipePhoto }> {
  if (!req.is('multipart/form-data')) return { input: parseRecipeInput(req.body) };

  let form: FormData;
  try {
    if (!Buffer.isBuffer(req.body)) throw new Error('Empty multipart body');
    form = await new Request('http://localhost', {
      method: 'POST',
      headers: { 'Content-Type': req.get('Content-Type')! },
      body: new Uint8Array(req.body),
    }).formData();
  } catch {
    invalidRequest([{ path: 'body', message: 'Не удалось прочитать данные формы' }]);
  }

  const recipe = form.get('recipe');
  if (typeof recipe !== 'string' || form.getAll('recipe').length !== 1) {
    invalidRequest([{ path: 'recipe', message: 'Передайте данные рецепта одним полем' }]);
  }
  if (Array.from(form.keys()).some(key => key !== 'recipe' && key !== 'photo')) {
    invalidRequest([{ path: 'body', message: 'Форма содержит неизвестные поля' }]);
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(recipe);
  } catch {
    invalidRequest([{ path: 'recipe', message: 'Ожидаются данные рецепта в формате JSON' }]);
  }
  const input = parseRecipeInput(decoded);
  const files = form.getAll('photo');
  if (files.length === 0) return { input };
  const file = files[0];
  if (files.length !== 1 || typeof file === 'string' || !file) {
    invalidRequest([{ path: 'photo', message: 'Выберите один файл с фотографией' }]);
  }
  if (input.removePhoto) validationFailed([{ path: 'photo', message: 'Выберите загрузку или удаление фото' }]);
  if (file.size > photoLimit) {
    throw new AppError(413, 'REQUEST_TOO_LARGE', 'Фото должно занимать до 5 МБ', [
      { path: 'photo', message: 'Фото должно занимать до 5 МБ' },
    ]);
  }
  const data = Buffer.from(await file.arrayBuffer());
  const contentType = imageType(data);
  if (!contentType) validationFailed([{ path: 'photo', message: 'Выберите изображение JPEG, PNG или WebP' }]);
  return { input, photo: { contentType, data } };
}

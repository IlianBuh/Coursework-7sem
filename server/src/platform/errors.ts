import type { ErrorRequestHandler } from 'express';

export interface FieldError {
  path: string;
  message: string;
}

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: FieldError[],
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function authRequired(): AppError {
  return new AppError(401, 'AUTH_REQUIRED', 'Войдите в аккаунт');
}

export function invalidRequest(fields?: FieldError[]): AppError {
  return new AppError(400, 'INVALID_REQUEST', 'Неверный формат запроса', fields);
}

export function validationFailed(fields: FieldError[]): AppError {
  return new AppError(422, 'VALIDATION_FAILED', 'Проверьте введённые данные', fields);
}

export function notFound(): AppError {
  return new AppError(404, 'NOT_FOUND', 'Запрошенный ресурс не найден');
}

function publicError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (typeof error === 'object' && error !== null && 'type' in error) {
    if (error.type === 'entity.parse.failed' || error.type === 'request.size.invalid') return invalidRequest();
    if (error.type === 'entity.too.large') return new AppError(413, 'REQUEST_TOO_LARGE', 'Тело запроса слишком большое');
    if (error.type === 'encoding.unsupported' || error.type === 'charset.unsupported') {
      return new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Неподдерживаемый формат запроса');
    }
  }
  return new AppError(500, 'INTERNAL_ERROR', 'Не удалось обработать запрос');
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const { status, code, message, fields } = publicError(error);
  if (status === 500) console.error('Ошибка обработки запроса', { method: req.method, code });
  if (status === 401) res.set('WWW-Authenticate', 'Session realm="vkusnyashka"');
  res.set('Cache-Control', 'private, no-store');
  res.status(status).json({ error: { code, message, ...(fields ? { fields } : {}) } });
};

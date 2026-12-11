import express, { type RequestHandler } from 'express';
import { AppError } from './errors.js';

const parse = express.json({ limit: '256kb', strict: false });

export const jsonBody: RequestHandler = (req, res, next) => {
  if (req.is('application/json') === false) {
    next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Ожидается тело запроса в формате JSON'));
    return;
  }
  parse(req, res, next);
};

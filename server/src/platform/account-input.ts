import { invalidRequest, validationFailed, type FieldError } from './errors.js';

const emailFormat = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u;

function strings<const Field extends string>(input: unknown, fields: readonly Field[]): Record<Field, string> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw invalidRequest();
  const data = input as Record<string, unknown>;
  const errors = fields
    .filter(field => !Object.hasOwn(data, field) || typeof data[field] !== 'string')
    .map(path => ({ path, message: 'Ожидается строка' }));
  if (errors.length) throw invalidRequest(errors);
  return data as Record<Field, string>;
}

function nameError(name: string): FieldError[] {
  const length = Array.from(name).length;
  return length < 2 || length > 50 ? [{ path: 'name', message: 'Введите имя от 2 до 50 символов' }] : [];
}

function emailError(email: string): FieldError[] {
  return Array.from(email).length > 254 || !emailFormat.test(email)
    ? [{ path: 'email', message: 'Введите корректный адрес электронной почты' }]
    : [];
}

function passwordError(password: string, path: string): FieldError[] {
  return Array.from(password).length < 8 || Buffer.byteLength(password, 'utf8') > 72
    ? [{ path, message: 'Пароль должен содержать не менее 8 символов и не более 72 байт UTF-8' }]
    : [];
}

function check(errors: FieldError[]): void {
  if (errors.length) throw validationFailed(errors);
}

export function registrationInput(input: unknown) {
  const body = strings(input, ['name', 'email', 'password']);
  const name = body.name.trim();
  const email = body.email.trim().toLowerCase();
  check([...nameError(name), ...emailError(email), ...passwordError(body.password, 'password')]);
  return { name, email, password: body.password };
}

export function signInInput(input: unknown) {
  const body = strings(input, ['email', 'password']);
  const email = body.email.trim().toLowerCase();
  check(emailError(email));
  return { email, password: body.password };
}

export function profileInput(input: unknown) {
  const name = strings(input, ['name']).name.trim();
  check(nameError(name));
  return { name };
}

export function changePasswordInput(input: unknown) {
  const { currentPassword, newPassword } = strings(input, ['currentPassword', 'newPassword']);
  const errors = passwordError(newPassword, 'newPassword');
  if (!currentPassword || Buffer.byteLength(currentPassword, 'utf8') > 72) {
    errors.push({ path: 'currentPassword', message: 'Неверный текущий пароль' });
  }
  check(errors);
  return { currentPassword, newPassword };
}

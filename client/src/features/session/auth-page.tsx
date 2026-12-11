import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { checkPassword, countCharacters, focusInvalid, FormError, formFailure, InputField } from '../../ui/forms';
import type { FormErrors } from '../../ui/forms';
import { useSession } from './session';

const defaultDestination = '/cabinet/my';

function isInternalDestination(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')
    && !/[\\\u0000-\u0020]/u.test(value) && !/^\/(login|register)(?:[/?#]|$)/u.test(value);
}

function readReturnPath(state: unknown) {
  if (!state || typeof state !== 'object' || !('returnTo' in state)) return undefined;
  return isInternalDestination(state.returnTo) ? state.returnTo : undefined;
}

export function RequireSession() {
  const { status, refresh } = useSession();
  const location = useLocation();

  if (status === 'authenticated') return <Outlet />;
  if (status === 'guest') {
    return <Navigate to="/login" replace state={{ returnTo: location.pathname + location.search + location.hash }} />;
  }
  return (
    <main className="vk-wrap vk-lift">
      {status === 'error'
        ? <section className="vk-panel vk-message">
          <h1>Не удалось проверить вход</h1>
          <button type="button" className="vk-button" onClick={() => void refresh()}>Повторить</button>
        </section>
        : <p role="status">Проверяем вход…</p>}
    </main>
  );
}

function AuthPage({ registering }: { registering: boolean }) {
  const session = useSession();
  const location = useLocation();
  const returnTo = readReturnPath(location.state);
  const [fields, setFields] = useState<FormErrors>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const target = returnTo ?? defaultDestination;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get('name') ?? '').trim();
    const email = String(data.get('email') ?? '').trim();
    const password = String(data.get('password') ?? '');
    const errors: FormErrors = {};
    if (registering && (countCharacters(name) < 2 || countCharacters(name) > 50)) {
      errors.name = 'Введите имя от 2 до 50 символов.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) || countCharacters(email) > 254) {
      errors.email = 'Введите корректный адрес почты.';
    }
    const passwordError = registering ? checkPassword(password) : password ? undefined : 'Введите пароль.';
    if (passwordError) errors.password = passwordError;
    setFields(errors);
    setFailure('');
    if (Object.keys(errors).length) {
      focusInvalid(form);
      return;
    }

    pending.current = true;
    setBusy(true);
    try {
      await (registering ? session.register({ name, email, password }) : session.login({ email, password }));
    } catch (error) {
      const result = formFailure(error, 'Не удалось сохранить данные. Попробуйте ещё раз.');
      setFailure(result.message);
      setFields(result.fields);
      focusInvalid(form);
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  if (session.status === 'authenticated') return <Navigate to={target} replace />;

  return (
    <main className="vk-wrap vk-auth">
      <div className="vk-auth-copy">
        <h1>{registering ? 'Регистрация' : 'Вход'}</h1>
        {returnTo && !registering && <p>Войдите, чтобы продолжить.</p>}
        <form className="vk-form-stack" noValidate onSubmit={submit} aria-busy={busy}>
          <FormError>{failure}</FormError>
          {registering && <InputField label="Имя" name="name" autoComplete="name" error={fields.name} required />}
          <InputField label="Электронная почта" name="email" type="email" autoComplete="email" placeholder="name@example.com" error={fields.email} required />
          <InputField label="Пароль" name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'}
            error={fields.password} hint={registering ? 'Не менее 8 символов.' : undefined} required />
          <button type="submit" className="vk-button vk-primary" disabled={busy}>
            {busy ? 'Подождите…' : registering ? 'Создать аккаунт' : 'Войти'}
          </button>
        </form>
        {registering
          ? <p>Уже есть аккаунт? <Link className="vk-link" state={location.state} to="/login">Войти</Link></p>
          : <p>Ещё нет аккаунта? <Link className="vk-link" state={location.state} to="/register">Зарегистрироваться</Link></p>}
      </div>
      <div className="vk-auth-image" aria-hidden="true">
        <img src={registering ? '/demo/cake.webp' : '/demo/syrniki.webp'} alt="" />
      </div>
    </main>
  );
}

export function LoginPage() {
  return <AuthPage key="login" registering={false} />;
}

export function RegisterPage() {
  return <AuthPage key="register" registering />;
}

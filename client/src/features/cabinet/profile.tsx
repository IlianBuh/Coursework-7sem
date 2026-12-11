import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from '../../api';
import type { CabinetGateway, User } from '../../api';
import { checkPassword, countCharacters, focusInvalid, FormError, formFailure, InputField } from '../../ui/forms';
import type { FormErrors } from '../../ui/forms';
import { useNotification } from '../../ui/notifications';
import { useSession } from '../session';

type ProfileProps = { user: User; gateway: CabinetGateway };

function NameForm({ user, gateway }: ProfileProps) {
  const { setUser, expire } = useSession();
  const notify = useNotification();
  const [name, setName] = useState(user.name);
  const [formError, setFormError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const next = name.trim();
    setFormError('');
    setFieldError('');
    const length = countCharacters(next);
    if (length < 2 || length > 50) {
      setFieldError('Введите имя от 2 до 50 символов.');
      focusInvalid(form);
      return;
    }

    pending.current = true;
    setBusy(true);
    try {
      const saved = await gateway.updateName(next);
      setName(saved.name);
      setUser(saved);
      notify('Имя сохранено.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        expire();
        return;
      }
      const result = formFailure(error, 'Не удалось сохранить имя.');
      setFieldError(result.fields.name ?? '');
      setFormError(result.message);
      focusInvalid(form);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="vk-panel" aria-labelledby="profile-identity">
      <h2 id="profile-identity">Личные данные</h2>
      <form className="vk-form-stack" noValidate onSubmit={submit} aria-busy={busy}>
        <FormError>{formError}</FormError>
        <InputField label="Имя" name="name" value={name} onChange={event => setName(event.target.value)}
          autoComplete="name" error={fieldError} required />
        <InputField label="Электронная почта" type="email" name="email" value={user.email} readOnly />
        <button type="submit" className="vk-button vk-primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить имя'}</button>
      </form>
    </section>
  );
}

function PasswordForm({ gateway }: Pick<ProfileProps, 'gateway'>) {
  const { expire } = useSession();
  const notify = useNotification();
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get('currentPassword') ?? '');
    const newPassword = String(data.get('newPassword') ?? '');
    const localErrors: FormErrors = {};
    if (!currentPassword) localErrors.currentPassword = 'Введите текущий пароль.';
    const newError = checkPassword(newPassword);
    if (newError) localErrors.newPassword = newError;
    else if (currentPassword === newPassword) localErrors.newPassword = 'Введите пароль, отличный от текущего.';
    setFieldErrors(localErrors);
    setFormError('');
    if (Object.keys(localErrors).length) {
      focusInvalid(form);
      return;
    }

    pending.current = true;
    setBusy(true);
    try {
      await gateway.changePassword({ currentPassword, newPassword });
      form.reset();
      notify('Пароль изменён.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        expire();
        return;
      }
      const result = formFailure(error, 'Не удалось сменить пароль.');
      setFieldErrors(result.fields);
      setFormError(result.message);
      focusInvalid(form);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="vk-panel" aria-labelledby="profile-password">
      <h2 id="profile-password">Смена пароля</h2>
      <form className="vk-form-stack" noValidate onSubmit={submit} aria-busy={busy}>
        <FormError>{formError}</FormError>
        <InputField label="Текущий пароль" type="password" autoComplete="current-password" name="currentPassword"
          error={fieldErrors.currentPassword} required />
        <InputField label="Новый пароль" type="password" autoComplete="new-password" name="newPassword"
          error={fieldErrors.newPassword} hint="Не менее 8 символов." required />
        <button type="submit" className="vk-button vk-primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сменить пароль'}</button>
      </form>
    </section>
  );
}

export function Profile({ user, gateway }: ProfileProps) {
  return <div className="vk-profile"><NameForm key={user.id} user={user} gateway={gateway} /><PasswordForm gateway={gateway} /></div>;
}

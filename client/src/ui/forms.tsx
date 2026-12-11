import { useId } from 'react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { ApiError } from '../api';

type FrameProps = {
  label: string;
  error?: string;
  hint?: string;
  wide?: boolean;
};

function FieldFrame({ label, wide, error, hint, children }: FrameProps & {
  children: (props: { id: string; 'aria-labelledby': string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <label className={wide ? 'vk-label vk-wide-field' : 'vk-label'} htmlFor={id}>
      <span id={`${id}-label`}>{label}</span>
      {children({ id, 'aria-labelledby': `${id}-label`, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy || undefined })}
      {hint && <span id={`${id}-hint`} className="vk-caption">{hint}</span>}
      {error && <span id={`${id}-error`} className="vk-error">{error}</span>}
    </label>
  );
}

export function InputField({ label, error, hint, wide, ...props }: FrameProps & ComponentPropsWithoutRef<'input'>) {
  return (
    <FieldFrame label={label} error={error} hint={hint} wide={wide}>
      {attributes => <input className="vk-field" {...props} {...attributes} />}
    </FieldFrame>
  );
}

export function TextAreaField({ label, error, hint, wide, ...props }: FrameProps & ComponentPropsWithoutRef<'textarea'>) {
  return (
    <FieldFrame label={label} error={error} hint={hint} wide={wide}>
      {attributes => <textarea className="vk-field" {...props} {...attributes} />}
    </FieldFrame>
  );
}

export function SelectField({ label, error, hint, wide, ...props }: FrameProps & ComponentPropsWithoutRef<'select'>) {
  return (
    <FieldFrame label={label} error={error} hint={hint} wide={wide}>
      {attributes => <select className="vk-field" {...props} {...attributes} />}
    </FieldFrame>
  );
}

export type FormErrors = Record<string, string>;

export function formFailure(error: unknown, fallback: string): { fields: FormErrors; message: string } {
  if (!(error instanceof ApiError)) return { fields: {}, message: fallback };
  const fields = Object.fromEntries((error.fields ?? []).map(field => [field.path, field.message]));
  return { fields, message: error.message || fallback };
}

export function countCharacters(value: string) {
  return Array.from(value).length;
}

export function checkPassword(value: string) {
  if (countCharacters(value) < 8) return 'Используйте не менее 8 символов.';
  if (new TextEncoder().encode(value).length > 72) return 'Пароль должен занимать не больше 72 байт.';
}

export function focusInvalid(form: HTMLFormElement) {
  requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}

export function FormError({ children }: { children?: string }) {
  return children ? <p className="vk-error vk-alert" role="alert">{children}</p> : null;
}

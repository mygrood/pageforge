import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

export function SaveForm({ children, onSave }: {
  children: ReactNode;
  onSave: (data: FormData) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setError('');
    try {
      await onSave(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  }
  return <form onSubmit={submit} className="editor">
    <fieldset disabled={saving}>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" type="submit">{saving ? 'Сохранение…' : 'Сохранить'}</button>
    </fieldset>
  </form>;
}

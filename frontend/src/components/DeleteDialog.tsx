import { useEffect, useRef, useState } from 'react';

export function DeleteDialog({ title, description, onDelete, onClose }: {
  title: string;
  description: string;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function confirm() {
    setDeleting(true);
    setError('');
    try {
      await onDelete();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setDeleting(false);
    }
  }

  return <dialog ref={dialog} className="delete-dialog" aria-labelledby="delete-title"
    onCancel={event => { event.preventDefault(); if (!deleting) onClose(); }}>
    <h2 id="delete-title">{title}</h2>
    <p>{description}</p>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" autoFocus disabled={deleting} onClick={onClose}>Отмена</button>
      <button type="button" className="danger-solid" disabled={deleting} onClick={confirm}>
        {deleting ? 'Удаление…' : 'Удалить'}
      </button>
    </div>
  </dialog>;
}

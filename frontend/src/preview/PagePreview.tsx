import { useEffect, useState } from 'react';
import { api } from '../api';

export function PagePreview({ path, title }: { path: string; title: string }) {
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<{ html: string }>(path, 'GET', undefined, controller.signal)
      .then(result => setHtml(result.html))
      .catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [path]);
  if (error) return <p className="error" role="alert">{error}</p>;
  return html ? <iframe className="preview" title={`Предпросмотр: ${title}`} sandbox="" srcDoc={html} />
    : <p role="status">Подготовка предпросмотра…</p>;
}

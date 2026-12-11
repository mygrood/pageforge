import { useEffect, useState } from 'react';
import { api, projectPath } from '../api';
import type { Page, Project, SiteTemplate } from '../api';

interface Starter {
  id: string;
  name: string;
}

interface Installed {
  pages: Page[];
  templates: SiteTemplate[];
  project: Project;
}

export function StarterTemplates({ projectId, onInstalled }: {
  projectId: number;
  onInstalled: (result: Installed) => void;
}) {
  const [options, setOptions] = useState<Starter[]>([]);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = `${projectPath(projectId)}templates/starters/`;

  useEffect(() => {
    const controller = new AbortController();
    api<Starter[]>(path, 'GET', undefined, controller.signal).then(items => {
      setOptions(items);
      setSelected(items[0]?.id ?? '');
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [path]);

  async function install() {
    setBusy(true);
    setError('');
    try {
      onInstalled(await api<Installed>(path, 'POST', { starter: selected }));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <fieldset className="editor" disabled={busy}>
    <legend>Готовый набор</legend>
    <p>Главная, три раздела и по две внутренние страницы в каждом разделе.</p>
    <label>Тип сайта<select value={selected} onChange={event => setSelected(event.target.value)}>
      {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <button className="primary" disabled={!selected} onClick={() => void install()}>
      {busy ? 'Создание…' : 'Создать страницы'}
    </button>
    {error && <p role="alert" className="error">{error}</p>}
  </fieldset>;
}

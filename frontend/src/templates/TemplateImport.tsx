import { useState } from 'react';
import { api, projectPath } from '../api';
import type { SiteTemplate } from '../api';

interface Report {
  entry: string;
  entries: string[];
  assets: string[];
  missing: string[];
}

export function TemplateImport({ projectId, onSaved }: { projectId: number; onSaved: (template: SiteTemplate) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<'zip' | 'folder'>('zip');
  const [report, setReport] = useState<Report>();
  const [entry, setEntry] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = `${projectPath(projectId)}templates/import/`;

  function form(nextEntry: string) {
    const data = new FormData();
    if (mode === 'zip') data.append('archive', files[0]);
    else {
      const directories = files.map(file => file.webkitRelativePath);
      const prefix = directories[0]?.split('/')[0] || '';
      files.forEach((file, index) => {
        const full = directories[index] || file.name;
        data.append('paths', prefix && full.startsWith(`${prefix}/`) ? full.slice(prefix.length + 1) : full);
        data.append('files', file);
      });
    }
    data.append('entry', nextEntry);
    return data;
  }

  async function inspect(nextEntry: string) {
    setBusy(true);
    setError('');
    try {
      const response = await api<Report>(path, 'POST', form(nextEntry));
      setReport(response);
      setEntry(response.entry);
    } catch (cause) {
      setReport(undefined);
      setError(String((cause as Error).message));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      const data = form(entry);
      data.append('name', name);
      data.append('action', 'import');
      onSaved(await api<SiteTemplate>(path, 'POST', data));
    } catch (cause) {
      setError(String((cause as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return <div className="editor"><fieldset disabled={busy}>
    <div className="bar">
      <button aria-pressed={mode === 'zip'} onClick={() => { setMode('zip'); setFiles([]); setReport(undefined); }}>ZIP</button>
      <button aria-pressed={mode === 'folder'} onClick={() => { setMode('folder'); setFiles([]); setReport(undefined); }}>Папка</button>
    </div>
    <label>Пакет вёрстки<input key={mode} type="file" accept={mode === 'zip' ? '.zip' : undefined}
      {...(mode === 'folder' ? { webkitdirectory: '', multiple: true } : {})}
      onChange={event => {
        const selection = Array.from(event.target.files ?? []);
        setFiles(selection);
        setReport(undefined);
        setEntry('');
        setError('');
        setName(selection[0]?.webkitRelativePath?.split('/')[0] || selection[0]?.name.replace(/\.zip$/i, '') || '');
      }} /></label>
    {!report && <button onClick={() => void inspect('')} disabled={!files.length}>Проверить содержимое</button>}
    {report && <>
      <label>Название<input value={name} maxLength={150} onChange={event => setName(event.target.value)} /></label>
      <label>Входной HTML<select value={entry} onChange={event => void inspect(event.target.value)}>
        {report.entries.map(item => <option key={item}>{item}</option>)}
      </select></label>
      <details><summary>Найденные файлы · {report.assets.length}</summary><ul>{report.assets.map(item => <li key={item}>{item}</li>)}</ul></details>
      <details open={report.missing.length > 0}><summary>Отсутствующие локальные файлы · {report.missing.length}</summary>
        <ul>{report.missing.map(item => <li key={item}>{item}</li>)}</ul>
      </details>
      <button className="primary" onClick={() => void save()} disabled={!name.trim()}>Импортировать и открыть</button>
    </>}
    {busy && <p role="status">Обработка пакета…</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </fieldset></div>;
}

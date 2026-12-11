import { useState } from 'react';
import { api, projectPath } from '../api';
import type { Page, Project, SiteTemplate } from '../api';

interface BatchRow {
  title: string;
  path: string;
  errors: string[];
}

export function TemplateBatch({ project, template, pages, onCreated, onBack }: {
  project: Project; template: SiteTemplate; pages: Page[]; onCreated: (ids: number[]) => Promise<void>; onBack: () => void;
}) {
  const [source, setSource] = useState<'list' | 'csv'>('list');
  const [text, setText] = useState('');
  const [delimiter, setDelimiter] = useState(';');
  const [parent, setParent] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<BatchRow[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = `${projectPath(project.id)}templates/${template.id}/batch/`;
  const choices = [
    ['title', 'Название страницы'], ['slug', 'Адресный сегмент'],
    ['meta_title', 'Meta title'], ['meta_description', 'Meta description'],
    ...template.fields.map(field => [`value:${field.key}`, field.label]),
  ];

  function resetInput() {
    setColumns([]);
    setMapping({});
    setRows(undefined);
    setError('');
  }

  async function run(action: 'columns' | 'preview' | 'create') {
    setError('');
    setBusy(true);
    try {
      const payload = { source, text, delimiter, parent, action,
        mapping: Object.fromEntries(Object.entries(mapping).filter(([, column]) => column)) };
      if (action === 'columns') {
        const response = await api<{ columns: string[] }>(path, 'POST', payload);
        setColumns(response.columns);
        setMapping({ title: response.columns[0] });
      } else if (action === 'preview') {
        setRows((await api<{ rows: BatchRow[] }>(path, 'POST', payload)).rows);
      } else {
        await onCreated((await api<{ ids: number[] }>(path, 'POST', payload)).ids);
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <div className="heading"><h2>Создать страницы</h2><button onClick={onBack} disabled={busy}>К редактору</button></div>
    <p>Одна строка создаёт одну страницу. У всех страниц этой пачки будет одна вёрстка, а значения полей можно задать отдельно.</p>
    <div className="editor"><fieldset disabled={busy}>
      <label>Шаблон<strong>{template.name}</strong></label>
      <label>Источник<select value={source} onChange={event => {
        setSource(event.target.value as 'list' | 'csv'); setText(''); resetInput();
      }}><option value="list">Список запросов</option><option value="csv">CSV</option></select></label>
      {source === 'csv' && <>
        <label>Файл CSV<input type="file" accept=".csv,text/csv" onChange={async event => {
          const file = event.target.files?.[0];
          if (file) {
            resetInput();
            if (file.size > 2_000_000) setError('Размер CSV превышает 2 МБ.');
            else setText(await file.text());
          }
        }} /></label>
        <label>Разделитель<select value={delimiter} onChange={event => { setDelimiter(event.target.value); resetInput(); }}>
          <option value=";">Точка с запятой</option><option value=",">Запятая</option><option value={'\t'}>Табуляция</option>
        </select></label>
      </>}
      <label>{source === 'list' ? 'По одному запросу на строку' : 'Содержимое CSV'}
        <textarea value={text} onChange={event => { setText(event.target.value); resetInput(); }} />
      </label>
      <label>Раздел сайта<select value={parent} onChange={event => { setParent(event.target.value); setRows(undefined); }}>
        <option value="">Корень сайта</option>{pages.map(page => <option key={page.id} value={page.id}>{page.path}</option>)}
      </select></label>
      <button onClick={() => void run('columns')} disabled={!text.trim()}>Сопоставить колонки</button>
      {columns.length > 0 && <>
        <h3>Сопоставление</h3>
        {choices.map(([key, label]) =>
          <label key={key}>{label}<select value={mapping[key] ?? ''} onChange={event => {
            setMapping(previous => ({ ...previous, [key]: event.target.value })); setRows(undefined);
          }}>
            <option value="">—</option>{columns.map(column => <option key={column}>{column}</option>)}
          </select></label>)}
        <button onClick={() => void run('preview')} disabled={!mapping.title}>Проверить адреса</button>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </fieldset></div>
    {rows && <div className="fields">
      <table><thead><tr><th>Страница</th><th>Адрес</th><th>Проверка</th></tr></thead><tbody>
        {rows.map((row, index) => <tr key={index}><td>{row.title}</td><td>{project.domain}{row.path}</td>
          <td className={row.errors.length ? 'error' : undefined}>{row.errors.join(' ') || 'Свободен'}</td>
        </tr>)}
      </tbody></table>
      <button className="primary" disabled={busy || rows.some(row => row.errors.length > 0)} onClick={() => void run('create')}>
        Создать черновики · {rows.length}
      </button>
    </div>}
  </section>;
}

export function BatchActions({ projectId, template, ids, onUpdated, onClear }: {
  projectId: number; template: SiteTemplate; ids: number[]; onUpdated: () => Promise<void>; onClear: () => void;
}) {
  const [field, setField] = useState('');
  const [value, setValue] = useState('');
  const [action, setAction] = useState<'fill' | 'publish'>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  async function apply() {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await api<void>(`${projectPath(projectId)}templates/${template.id}/batch/`, 'PATCH', { ids, action, field, value });
      await onUpdated();
      setStatus(action === 'publish' ? 'Пачка опубликована.' : 'Поле обновлено во всех страницах пачки.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
      setAction(undefined);
    }
  }
  return <div className="batch-actions">
    <div className="filter">
      <span>Новая пачка · {ids.length}</span>
      <button onClick={onClear} disabled={busy}>Показать все страницы</button>
      <button onClick={() => setAction('publish')} disabled={busy}>Опубликовать пачку</button>
    </div>
    {!!template.fields.length && <div className="filter">
      <label>Поле <select value={field} onChange={event => setField(event.target.value)} disabled={busy}>
        <option value="">Выберите поле</option>{template.fields.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select></label>
      <label>Значение <input value={value} onChange={event => setValue(event.target.value)} disabled={busy} /></label>
      <button disabled={!field || busy} onClick={() => setAction('fill')}>Заполнить всю пачку</button>
    </div>}
    {action && <div className="filter" role="group" aria-label="Подтверждение действия для пачки">
      <span>{action === 'fill' ? 'Заменить значение поля во всех страницах пачки?' : 'Опубликовать все страницы пачки?'}</span>
      <button disabled={busy} onClick={() => setAction(undefined)}>Отмена</button>
      <button className="primary" disabled={busy} onClick={() => void apply()}>Подтвердить</button>
    </div>}
    {status && <p className="notice" role="status">{status}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}

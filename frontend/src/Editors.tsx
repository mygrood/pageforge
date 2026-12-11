import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { api, projectPath } from './api';
import type { EditableField, Page, Project, SiteTemplate } from './api';
import { transliterate } from './translit';

function SaveForm({ children, onSave }: {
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

export function ProjectEditor({ project, onSaved }: { project?: Project; onSaved: (project: Project) => void }) {
  return <SaveForm onSave={async data => {
    onSaved(await api<Project>(project ? projectPath(project.id) : '/projects/', project ? 'PUT' : 'POST', Object.fromEntries(data)));
  }}>
    <label>Название<input name="name" defaultValue={project?.name} maxLength={150} required /></label>
    <label>Домен<input name="domain" defaultValue={project?.domain} maxLength={255} /></label>
    <label>Описание<textarea name="description" defaultValue={project?.description} /></label>
  </SaveForm>;
}

export function PageEditor({ project, page, pages, templates, parentId, onSaved }: {
  project: Project; page?: Page; pages: Page[]; templates: SiteTemplate[];
  parentId?: number; onSaved: (page: Page) => Promise<void>;
}) {
  const [slug, setSlug] = useState(page?.slug ?? '');
  const [customSlug, setCustomSlug] = useState(Boolean(page));
  if (!templates.length) return <p>Импортируйте HTML-шаблон во вкладке «Шаблоны».</p>;
  const basePath = `${projectPath(project.id)}pages/`;
  return <SaveForm onSave={async data => {
    const values = Object.fromEntries(data);
    await onSaved(await api<Page>(page ? `${basePath}${page.id}/` : basePath, page ? 'PUT' : 'POST', {
      ...values, parent: values.parent || null, published: data.has('published'),
    }));
  }}>
    <label>Заголовок<input name="title" defaultValue={page?.title} maxLength={200} required
      onChange={event => { if (!customSlug) setSlug(transliterate(event.target.value)); }} /></label>
    <label>Адресный сегмент<input name="slug" value={slug} maxLength={120} required
      onChange={event => { setCustomSlug(true); setSlug(event.target.value); }} /></label>
    <label>Родитель<select name="parent" defaultValue={page?.parent ?? parentId ?? ''}>
      <option value="">Корень проекта</option>
      {pages.filter(item => !page || (item.id !== page.id && !item.path.startsWith(`${page.path}/`)))
        .map(item => <option key={item.id} value={item.id}>{item.path}</option>)}
    </select></label>
    <label>Шаблон<select name="template" defaultValue={page?.template ?? templates[0].id}>
      {templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>Порядок<input type="number" name="position" min={0} defaultValue={page?.position ?? 0} required /></label>
    <label>Опубликована<input type="checkbox" name="published" defaultChecked={page?.published} /></label>
    <label>Meta title<input name="meta_title" defaultValue={page?.meta_title} maxLength={200} /></label>
    <label>Meta description<textarea name="meta_description" defaultValue={page?.meta_description} /></label>
  </SaveForm>;
}

export function TemplateEditor({ projectId, template, onSaved }: {
  projectId: number; template?: SiteTemplate; onSaved: (template: SiteTemplate) => void;
}) {
  const basePath = `${projectPath(projectId)}templates/`;
  return <SaveForm onSave={async data => {
    for (const name of ['source', 'stylesheet']) {
      const file = data.get(name);
      if (file instanceof File && !file.name) data.delete(name);
    }
    onSaved(await api<SiteTemplate>(template ? `${basePath}${template.id}/` : basePath, template ? 'PUT' : 'POST', data));
  }}>
    <label>Название<input name="name" defaultValue={template?.name} maxLength={150} required /></label>
    <label>HTML (UTF-8)<input name="source" type="file" accept=".html,.htm" required={!template} /></label>
    <label>CSS (UTF-8)<input name="stylesheet" type="file" accept=".css" /></label>
    {template && <p className="muted">HTML · {template.source.split('/').at(-1)}
      {template.stylesheet && <><br />CSS · {template.stylesheet.split('/').at(-1)}</>}
    </p>}
  </SaveForm>;
}

export function FieldEditor({ projectId, template, field, onSaved }: {
  projectId: number; template: SiteTemplate; field?: EditableField; onSaved: (template: SiteTemplate) => void;
}) {
  const basePath = `${projectPath(projectId)}templates/${template.id}/fields/`;
  return <SaveForm onSave={async data => {
    onSaved(await api<SiteTemplate>(field ? `${basePath}${field.id}/` : basePath, field ? 'PUT' : 'POST', Object.fromEntries(data)));
  }}>
    <p>Укажите в HTML атрибут <code>data-seo-field="ключ"</code> на редактируемом элементе.</p>
    <label>Ключ<input name="key" defaultValue={field?.key} pattern="[a-z][a-z0-9_\\-]*" maxLength={64} disabled={!!field} required /></label>
    <label>Подпись<input name="label" defaultValue={field?.label} maxLength={150} required /></label>
    <label>Значение по умолчанию<textarea name="default" defaultValue={field?.default} /></label>
  </SaveForm>;
}

export function ContentEditor({ projectId, page, template, onSaved }: {
  projectId: number; page: Page; template: SiteTemplate; onSaved: (values: Page['values']) => void;
}) {
  if (!template.fields.length) return <p>Добавьте редактируемые поля в настройках шаблона.</p>;
  return <SaveForm onSave={async data => {
    onSaved(await api<Page['values']>(`${projectPath(projectId)}pages/${page.id}/content/`, 'PUT', Object.fromEntries(data)));
  }}>
    {template.fields.map(field => <label key={field.id}>{field.label}
      <textarea name={field.key} defaultValue={page.values[field.key] ?? field.default} />
    </label>)}
  </SaveForm>;
}

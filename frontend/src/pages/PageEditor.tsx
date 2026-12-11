import { useState } from 'react';
import { api, projectPath } from '../api';
import type { Page, Project, SiteTemplate } from '../api';
import { SaveForm } from '../components/SaveForm';
import { transliterate } from './translit';

export function PageEditor({ project, page, pages, templates, parentId, onSaved }: {
  project: Project; page?: Page; pages: Page[]; templates: SiteTemplate[];
  parentId?: number; onSaved: (page: Page) => Promise<void>;
}) {
  const [slug, setSlug] = useState(page?.slug ?? '');
  const [customSlug, setCustomSlug] = useState(Boolean(page));
  const availableTemplates = templates.filter(template => !template.archived || template.id === page?.template);
  if (!availableTemplates.length) return <p>Импортируйте HTML-шаблон во вкладке «Шаблоны».</p>;
  const basePath = `${projectPath(project.id)}pages/`;
  return <SaveForm onSave={async data => {
    const values = Object.fromEntries(data);
    await onSaved(await api<Page>(page ? `${basePath}${page.id}/` : basePath, page ? 'PUT' : 'POST', {
      ...values, parent: values.parent || null, published: data.has('published'), show_in_menu: data.has('show_in_menu'),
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
    <label>Шаблон<select name="template" defaultValue={page?.template ?? availableTemplates[0].id}>
      {availableTemplates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>Порядок<input type="number" name="position" min={0} defaultValue={page?.position ?? 0} required /></label>
    <label>Опубликована<input type="checkbox" name="published" defaultChecked={page?.published} /></label>
    <label>В главном меню<input type="checkbox" name="show_in_menu" defaultChecked={page?.show_in_menu ?? true} title="Для страниц верхнего уровня" /></label>
    <label>Meta title<input name="meta_title" defaultValue={page?.meta_title} maxLength={200} /></label>
    <label>Meta description<textarea name="meta_description" defaultValue={page?.meta_description} /></label>
  </SaveForm>;
}

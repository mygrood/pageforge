import { api, projectPath } from '../api';
import type { Page, SiteTemplate } from '../api';
import { SaveForm } from '../components/SaveForm';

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

import { api, projectPath } from '../api';
import type { SiteTemplate } from '../api';
import { SaveForm } from '../components/SaveForm';

export function StandaloneTemplateImport({ projectId, onSaved }: {
  projectId: number; onSaved: (template: SiteTemplate) => void;
}) {
  const basePath = `${projectPath(projectId)}templates/`;
  return <SaveForm onSave={async data => {
    for (const name of ['source', 'stylesheet']) {
      const file = data.get(name);
      if (file instanceof File && !file.name) data.delete(name);
    }
    onSaved(await api<SiteTemplate>(basePath, 'POST', data));
  }}>
    <label>Название<input name="name" maxLength={150} required /></label>
    <label>HTML (UTF-8)<input name="source" type="file" accept=".html,.htm" required /></label>
    <label>CSS (UTF-8)<input name="stylesheet" type="file" accept=".css" /></label>
  </SaveForm>;
}

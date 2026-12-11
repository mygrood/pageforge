import { useState } from 'react';
import { api, projectPath } from '../api';
import type { Project } from '../api';
import { SaveForm } from '../components/SaveForm';

export function ProjectEditor({ project, onSaved }: { project?: Project; onSaved: (project: Project) => void }) {
  return <SaveForm onSave={async data => {
    if (!project) data.set('theme', 'light');
    onSaved(await api<Project>(project ? projectPath(project.id) : '/projects/', project ? 'PUT' : 'POST', Object.fromEntries(data)));
  }}>
    <label>Название<input name="name" defaultValue={project?.name} maxLength={150} required /></label>
    <label>Домен<input name="domain" defaultValue={project?.domain} maxLength={255} /></label>
    <label>Описание<textarea name="description" defaultValue={project?.description} /></label>
  </SaveForm>;
}

export function ProjectStyleEditor({ project, onSaved }: { project: Project; onSaved: (project: Project) => void }) {
  const [source, setSource] = useState(project.site_css ? 'custom' : project.theme);
  return <SaveForm onSave={async data => {
    const file = data.get('stylesheet');
    if (file instanceof File && !file.name) data.delete('stylesheet');
    if (source === 'custom') {
      if (!data.has('stylesheet') && !project.site_css) throw new Error('Выберите CSS-файл.');
    } else {
      data.delete('stylesheet');
      data.set('theme', source);
      if (project.site_css) data.set('clear', 'true');
    }
    onSaved(await api<Project>(`${projectPath(project.id)}style/`, 'PUT', data));
  }}>
    <p className="muted">Этот CSS применяется ко всем страницам проекта.</p>
    <label>CSS сайта<select value={source} onChange={event => setSource(event.target.value)}>
      <option value="">Без общего CSS</option>
      <option value="light">light.css · Светлая</option>
      <option value="dark">dark.css · Тёмная</option>
      <option value="warm">warm.css · Тёплая</option>
      <option value="custom">Свой CSS-файл</option>
    </select></label>
    {source === 'custom' && <>
      <label>Файл CSS<input name="stylesheet" type="file" accept=".css,text/css" required={!project.site_css} /></label>
      {project.site_css && <p className="muted">Текущий файл: {project.site_css.split('/').at(-1)}</p>}
    </>}
  </SaveForm>;
}

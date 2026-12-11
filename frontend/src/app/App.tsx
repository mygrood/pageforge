import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Project } from '../api';
import { ProjectEditor } from '../projects/ProjectEditors';
import { ProjectSwitcher } from './ProjectSwitcher';
import { Workspace } from './Workspace';

export function App() {
  const [projects, setProjects] = useState<Project[]>();
  const [activeId, setActiveId] = useState<number>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<Project[]>('/projects/', 'GET', undefined, controller.signal)
      .then(setProjects).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, []);

  const active = projects?.find(project => project.id === activeId);

  function saveProject(project: Project) {
    setProjects(previous => [...(previous ?? []).filter(item => item.id !== project.id), project]
      .sort((left, right) => left.name.localeCompare(right.name, 'ru')));
    setCreating(false);
    setActiveId(project.id);
  }

  function openProjects() {
    setActiveId(undefined);
    setCreating(false);
  }

  function removeProject(id: number) {
    setProjects(previous => previous?.filter(project => project.id !== id));
    openProjects();
  }

  return <>
    <header className="top">
      <span className="brand">PAGEFORGE</span>
      {active && <ProjectSwitcher project={active} projects={projects ?? []}
        onSelect={setActiveId} onProjects={openProjects} />}
    </header>
    {active ? <Workspace key={active.id} project={active} onProjectSaved={saveProject} onProjectDeleted={removeProject} />
      : <div className="workspace">
        <aside className="sidebar"><nav><button aria-current="page" onClick={openProjects}>Проекты</button></nav></aside>
        <main>
          <div className="heading"><h1>{creating ? 'Новый проект' : 'Проекты сайтов'}</h1>
            {creating
              ? <button onClick={() => setCreating(false)}>К проектам</button>
              : <button className="primary" onClick={() => setCreating(true)}>Создать проект</button>}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          {creating ? <ProjectEditor onSaved={saveProject} />
            : projects ? <table><thead><tr><th>Проект</th><th>Домен</th><th>Описание</th></tr></thead><tbody>
              {projects.length ? projects.map(project => <tr key={project.id}>
                <td><button className="text-action" onClick={() => setActiveId(project.id)}>{project.name}</button></td>
                <td>{project.domain || '—'}</td><td>{project.description}</td>
              </tr>) : <tr><td colSpan={3}>Создайте первый проект или загрузите демонстрационные данные.</td></tr>}
            </tbody></table> : !error && <p role="status">Загрузка проектов…</p>}
        </main>
      </div>}
  </>;
}

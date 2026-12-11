import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, projectPath } from './api';
import type { EditableField, Page, Project, SiteTemplate } from './api';
import { ContentEditor, FieldEditor, PageEditor, ProjectEditor, TemplateEditor } from './Editors';
import { ResourceTree } from './ResourceTree';
import './studio.css';

type Section = 'pages' | 'templates' | 'content' | 'settings' | 'planned';
type PageMode = 'details' | 'content' | 'preview';

const sections: Record<Section, string> = {
  pages: 'Страницы', templates: 'Шаблоны', content: 'Контент',
  settings: 'Настройки', planned: 'В разработке',
};

function App() {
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

  return <>
    <header className="top">
      <button className="brand" onClick={openProjects}>PAGEFORGE</button>
      {active && <span className="project-name">{active.name}</span>}
    </header>
    {active ? <Workspace key={active.id} project={active} onProjects={openProjects} onProjectSaved={saveProject} />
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

function Workspace({ project, onProjects, onProjectSaved }: {
  project: Project; onProjects: () => void; onProjectSaved: (project: Project) => void;
}) {
  const [section, setSection] = useState<Section>('pages');
  const [pages, setPages] = useState<Page[]>();
  const [templates, setTemplates] = useState<SiteTemplate[]>();
  const [pageId, setPageId] = useState<number>();
  const [newPage, setNewPage] = useState(false);
  const [parentId, setParentId] = useState<number>();
  const [pageMode, setPageMode] = useState<PageMode>('details');
  const [templateId, setTemplateId] = useState<number>();
  const [newTemplate, setNewTemplate] = useState(false);
  const [field, setField] = useState<EditableField | 'new'>();
  const [gridTemplateId, setGridTemplateId] = useState<number>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const path = projectPath(project.id);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<Page[]>(`${path}pages/`, 'GET', undefined, controller.signal),
      api<SiteTemplate[]>(`${path}templates/`, 'GET', undefined, controller.signal),
    ]).then(([nextPages, nextTemplates]) => {
      setPages(nextPages);
      setTemplates(nextTemplates);
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [path]);

  const selectedPage = pages?.find(page => page.id === pageId);
  const pageTemplate = templates?.find(template => template.id === selectedPage?.template);
  const selectedTemplate = templates?.find(template => template.id === templateId);
  const gridTemplate = templates?.find(template => template.id === gridTemplateId) ?? templates?.[0];

  function navigate(next: Section) {
    setSection(next);
    setNotice('');
    setField(undefined);
  }

  function openPage(id: number, mode: PageMode = 'details') {
    navigate('pages');
    setNewPage(false);
    setPageId(id);
    setPageMode(mode);
  }

  function createPage(parent?: number) {
    if (!templates?.length) {
      navigate('templates');
      setNewTemplate(true);
      setNotice('Импортируйте шаблон, чтобы создать первую страницу.');
      return;
    }
    navigate('pages');
    setPageId(undefined);
    setParentId(parent);
    setNewPage(true);
    setPageMode('details');
  }

  function storeTemplate(template: SiteTemplate) {
    setTemplates(previous => [...(previous ?? []).filter(item => item.id !== template.id), template]
      .sort((left, right) => left.name.localeCompare(right.name, 'ru')));
    setTemplateId(template.id);
    setNewTemplate(false);
    setField(undefined);
    setNotice('Шаблон сохранён.');
  }

  function openTemplate(id?: number) {
    setTemplateId(id);
    setNewTemplate(id === undefined);
    setField(undefined);
    setNotice('');
  }

  let title = sections[section];
  if (section === 'pages') {
    title = newPage ? 'Новая страница' : selectedPage?.title ?? title;
  } else if (section === 'templates') {
    title = field ? 'Редактируемое поле' : newTemplate ? 'Импорт шаблона' : selectedTemplate?.name ?? title;
  }

  return <div className="workspace">
    <aside className="sidebar"><nav aria-label="Модули">
      <button onClick={onProjects}>Проекты</button>
      {(Object.keys(sections) as Section[]).map(key =>
        <button key={key} aria-current={section === key ? 'page' : undefined} onClick={() => navigate(key)}>{sections[key]}</button>)}
    </nav></aside>
    {section === 'pages' && pages && <ResourceTree pages={pages} selectedId={pageId}
      onSelect={openPage} onCreate={() => createPage()} />}
    <main>
      <div className="heading"><h1>{title}</h1>
        {section === 'pages' && selectedPage && <>
          <button aria-pressed={pageMode === 'details'} onClick={() => openPage(selectedPage.id)}>Свойства</button>
          <button aria-pressed={pageMode === 'content'} onClick={() => openPage(selectedPage.id, 'content')}>Поля</button>
          <button aria-pressed={pageMode === 'preview'} onClick={() => openPage(selectedPage.id, 'preview')}>Предпросмотр</button>
          <button onClick={() => createPage(selectedPage.id)}>+ Подстраница</button>
        </>}
        {section === 'templates' && (selectedTemplate || newTemplate)
          && <button onClick={() => { setTemplateId(undefined); setNewTemplate(false); setField(undefined); }}>К шаблонам</button>}
        {section === 'templates' && !selectedTemplate && !newTemplate
          && <button className="primary" onClick={() => openTemplate()}>Импортировать HTML</button>}
      </div>
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {(!pages || !templates) && !error && <p role="status">Загрузка проекта…</p>}
      {pages && templates && section === 'pages' && <>
        {(newPage || selectedPage) && pageMode === 'details'
          ? <PageEditor key={selectedPage?.id ?? `new-${parentId}`} project={project} page={selectedPage}
              pages={pages} templates={templates} parentId={parentId} onSaved={async page => {
                const next = await api<Page[]>(`${path}pages/`);
                setPages(next);
                openPage(page.id);
                setNotice('Страница сохранена.');
              }} />
          : selectedPage && pageMode === 'content' && pageTemplate
            ? <ContentEditor key={selectedPage.id} projectId={project.id} page={selectedPage} template={pageTemplate}
                onSaved={values => {
                  setPages(previous => previous?.map(item => item.id === selectedPage.id ? { ...item, values } : item));
                  setNotice('Поля сохранены.');
                }} />
            : selectedPage && pageMode === 'preview'
              ? <Preview key={selectedPage.id} path={`${path}pages/${selectedPage.id}/preview/`} title={selectedPage.title} />
              : <table><thead><tr><th>Страница</th><th>Путь</th><th>Статус</th></tr></thead><tbody>
                {pages.length ? pages.map(page => <tr key={page.id}>
                  <td><button className="text-action" onClick={() => openPage(page.id)}>{page.title}</button></td>
                  <td><code>{page.path}</code></td><td>{page.published ? 'Опубликована' : 'Черновик'}</td>
                </tr>) : <tr><td colSpan={3}>Добавьте первую страницу.</td></tr>}
              </tbody></table>}
      </>}
      {templates && section === 'templates' && <>
        {field && selectedTemplate
          ? <FieldEditor key={field === 'new' ? 'new' : field.id} projectId={project.id}
              template={selectedTemplate} field={field === 'new' ? undefined : field} onSaved={storeTemplate} />
          : selectedTemplate || newTemplate
            ? <>
              <TemplateEditor key={selectedTemplate?.id ?? 'new'} projectId={project.id} template={selectedTemplate} onSaved={storeTemplate} />
              {selectedTemplate && <section className="fields">
                <div className="bar"><h2>Редактируемые поля</h2><button onClick={() => setField('new')}>Добавить поле</button></div>
                <table><thead><tr><th>Поле</th><th>Ключ</th><th>Значение по умолчанию</th></tr></thead><tbody>
                  {selectedTemplate.fields.length ? selectedTemplate.fields.map(item => <tr key={item.id}>
                    <td><button className="text-action" onClick={() => setField(item)}>{item.label}</button></td>
                    <td><code>{item.key}</code></td><td>{item.default}</td>
                  </tr>) : <tr><td colSpan={3}>Поля ещё не настроены.</td></tr>}
                </tbody></table>
              </section>}
            </>
            : <table><thead><tr><th>Шаблон</th><th>HTML-файл</th><th>Поля</th></tr></thead><tbody>
              {templates.length ? templates.map(template => <tr key={template.id}>
                <td><button className="text-action" onClick={() => openTemplate(template.id)}>{template.name}</button></td>
                <td>{template.source.split('/').at(-1)}</td><td>{template.fields.length}</td>
              </tr>) : <tr><td colSpan={3}>Импортируйте первый HTML-шаблон.</td></tr>}
            </tbody></table>}
      </>}
      {pages && templates && section === 'content' && (gridTemplate
        ? <ContentGrid templates={templates} template={gridTemplate} pages={pages}
            onTemplate={setGridTemplateId} onPage={id => openPage(id, 'content')} />
        : <p>Импортируйте шаблон и настройте редактируемые поля.</p>)}
      {section === 'settings' && <ProjectEditor project={project} onSaved={updated => {
        onProjectSaved(updated);
        setNotice('Настройки сохранены.');
      }} />}
      {section === 'planned' && <ul>
        <li>Поисковые запросы и интеграция с ГАР</li><li>Цепочки промптов и импорт результатов</li>
        <li>SEO-аудит</li><li>Экспорт статического сайта</li>
      </ul>}
    </main>
  </div>;
}

function ContentGrid({ templates, template, pages, onTemplate, onPage }: {
  templates: SiteTemplate[]; template: SiteTemplate; pages: Page[];
  onTemplate: (id: number) => void; onPage: (id: number) => void;
}) {
  const rows = pages.filter(page => page.template === template.id);
  return <>
    <label className="filter">Шаблон<select value={template.id} onChange={event => onTemplate(Number(event.target.value))}>
      {templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <div className="scroll"><table>
      <thead><tr><th>Страница</th>{template.fields.map(field => <th key={field.id}>{field.label}</th>)}</tr></thead>
      <tbody>{rows.length ? rows.map(page => <tr key={page.id}>
        <td><button className="text-action" onClick={() => onPage(page.id)}>{page.title}</button></td>
        {template.fields.map(field => <td key={field.id}><div className="cell-text">{page.values[field.key] ?? field.default}</div></td>)}
      </tr>) : <tr><td colSpan={template.fields.length + 1}>У шаблона пока нет страниц.</td></tr>}</tbody>
    </table></div>
  </>;
}

function Preview({ path, title }: { path: string; title: string }) {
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

createRoot(document.getElementById('root')!).render(<App />);

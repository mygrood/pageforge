import { useEffect, useState } from 'react';
import { api, projectPath } from '../api';
import type { Page, Project, SiteTemplate } from '../api';
import { DeleteDialog } from '../components/DeleteDialog';
import { ContentEditor } from '../content/ContentEditor';
import { ContentGrid } from '../content/ContentGrid';
import { PageEditor } from '../pages/PageEditor';
import { ResourceTree } from '../pages/ResourceTree';
import { PagePreview } from '../preview/PagePreview';
import { SitePreview } from '../preview/SitePreview';
import { ProjectEditor, ProjectStyleEditor } from '../projects/ProjectEditors';
import { LandingEditor } from '../templates/editor/LandingEditor';
import { StandaloneTemplateImport } from '../templates/StandaloneTemplateImport';
import { StarterTemplates } from '../templates/StarterTemplates';
import { BatchActions, TemplateBatch } from '../templates/TemplateBatch';
import { TemplateImport } from '../templates/TemplateImport';

type Section = 'pages' | 'templates' | 'style' | 'site' | 'content' | 'queries' | 'generation' | 'audit' | 'build' | 'settings';
type PageMode = 'details' | 'content' | 'preview';

const sections: Record<Section, string> = {
  pages: 'Страницы', site: 'Предпросмотр сайта', templates: 'Шаблоны', style: 'Стиль сайта', content: 'Контент',
  queries: 'Запросы', generation: 'Генерация', audit: 'Аудит', build: 'Сборка',
  settings: 'Настройки',
};

const plannedSections: Partial<Record<Section, string>> = {
  queries: 'Работа с поисковыми запросами и данными ГАР пока недоступна.',
  generation: 'Цепочки промптов и импорт результатов генерации пока недоступны.',
  audit: 'Проверка SEO-параметров страниц пока недоступна.',
  build: 'Сборка и экспорт статического сайта в ZIP пока недоступны.',
};

export function Workspace({ project, onProjectSaved, onProjectDeleted }: {
  project: Project; onProjectSaved: (project: Project) => void;
  onProjectDeleted: (id: number) => void;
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
  const [singleImport, setSingleImport] = useState(false);
  const [batchTemplate, setBatchTemplate] = useState<SiteTemplate>();
  const [batchIds, setBatchIds] = useState<number[]>();
  const [gridTemplateId, setGridTemplateId] = useState<number>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [deletion, setDeletion] = useState<{
    title: string; description: string; run: () => Promise<void>;
  }>();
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
  const gridTemplate = templates?.find(template => template.id === gridTemplateId)
    ?? templates?.find(template => pages?.some(page => page.template === template.id))
    ?? templates?.[0];

  function navigate(next: Section) {
    setSection(next);
    setNotice('');
    setBatchTemplate(undefined);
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

  function storeTemplate(template: SiteTemplate, imported = false) {
    setTemplates(previous => [...(previous ?? []).filter(item => item.id !== template.id), template]
      .sort((left, right) => left.name.localeCompare(right.name, 'ru')));
    setTemplateId(template.id);
    setNewTemplate(false);
    setNotice(imported ? 'Шаблон импортирован.' : '');
  }

  function openTemplate(id?: number) {
    setTemplateId(id);
    setNewTemplate(id === undefined);
    setSingleImport(false);
    setBatchTemplate(undefined);
    setNotice('');
  }

  function requestPageDeletion(page: Page) {
    setDeletion({
      title: `Удалить страницу «${page.title}»?`,
      description: 'Свойства страницы и значения её полей будут удалены.',
      run: async () => {
        await api<void>(`${path}pages/${page.id}/`, 'DELETE');
        setPages(previous => previous?.filter(item => item.id !== page.id));
        setPageId(undefined);
        setNotice('Страница удалена.');
      },
    });
  }

  function requestTemplateDeletion(template: SiteTemplate) {
    setDeletion({
      title: `Удалить шаблон «${template.name}»?`,
      description: 'HTML, CSS и настройки полей этого шаблона будут удалены.',
      run: async () => {
        await api<void>(`${path}templates/${template.id}/`, 'DELETE');
        setTemplates(previous => previous?.filter(item => item.id !== template.id));
        setTemplateId(undefined);
        setNotice('Шаблон удалён.');
      },
    });
  }

  function requestProjectDeletion() {
    setDeletion({
      title: `Удалить проект «${project.name}»?`,
      description: 'Страницы, их значения и CSS сайта будут удалены. Общая библиотека шаблонов сохранится.',
      run: async () => {
        await api<void>(path, 'DELETE');
        onProjectDeleted(project.id);
      },
    });
  }

  let title = sections[section];
  if (section === 'pages') {
    title = newPage ? 'Новая страница' : selectedPage?.title ?? title;
  } else if (section === 'templates') {
    title = newTemplate ? 'Добавление шаблонов' : selectedTemplate?.name ?? title;
  }

  return <div className="workspace">
    <aside className="sidebar"><nav aria-label="Модули">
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
          <button className="danger-text" onClick={() => requestPageDeletion(selectedPage)}>Удалить страницу</button>
        </>}
        {section === 'templates' && (selectedTemplate || newTemplate)
          && <button onClick={() => { setTemplateId(undefined); setNewTemplate(false); setBatchTemplate(undefined); setNotice(''); }}>К шаблонам</button>}
        {section === 'templates' && !selectedTemplate && !newTemplate
          && <>
            <button onClick={() => navigate('style')}>CSS сайта</button>
            <button className="primary" onClick={() => openTemplate()}>Добавить шаблон</button>
          </>}
        {section === 'templates' && selectedTemplate && !selectedTemplate.library_key && !batchTemplate
          && <button className="danger-text" onClick={() => requestTemplateDeletion(selectedTemplate)}>Удалить шаблон</button>}
        {section === 'settings' && <button className="danger-text" onClick={requestProjectDeletion}>Удалить проект</button>}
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
              ? <PagePreview key={selectedPage.id} path={`${path}pages/${selectedPage.id}/preview/`} title={selectedPage.title} />
              : <table><thead><tr><th>Страница</th><th>Путь</th><th>Статус</th></tr></thead><tbody>
                {pages.length ? pages.map(page => <tr key={page.id}>
                  <td><button className="text-action" onClick={() => openPage(page.id)}>{page.title}</button></td>
                  <td><code>{page.path}</code></td><td>{page.published ? 'Опубликована' : 'Черновик'}</td>
                </tr>) : <tr><td colSpan={3}>Добавьте первую страницу.</td></tr>}
              </tbody></table>}
      </>}
      {templates && section === 'templates' && <>
        {batchTemplate ? <TemplateBatch project={project} template={batchTemplate} pages={pages ?? []}
          onBack={() => setBatchTemplate(undefined)} onCreated={async ids => {
            const next = await api<Page[]>(`${path}pages/`);
            setPages(next);
            setGridTemplateId(batchTemplate.id);
            setBatchIds(ids);
            navigate('content');
            setNotice(`Создано черновиков: ${ids.length}.`);
          }} />
          : selectedTemplate
            ? <LandingEditor key={selectedTemplate.id} projectId={project.id} template={selectedTemplate} pages={pages ?? []}
                onSaved={storeTemplate} onBatch={setBatchTemplate} />
            : newTemplate
              ? <>
                {pages?.length === 0 && <StarterTemplates projectId={project.id} onInstalled={result => {
                  const added = new Set(result.templates.map(template => template.id));
                  setTemplates(previous => [...(previous ?? []).filter(template => !added.has(template.id)), ...result.templates]
                    .sort((left, right) => left.name.localeCompare(right.name, 'ru')));
                  onProjectSaved(result.project);
                  setPages(result.pages);
                  openPage(result.pages[0].id);
                  setNotice(`Создано страниц: ${result.pages.length}.`);
                }} />}
                <div className="filter"><button onClick={() => setSingleImport(!singleImport)}>
                  {singleImport ? 'Импортировать папку или ZIP' : 'Импортировать HTML и CSS отдельно'}
                </button></div>
                {singleImport
                  ? <StandaloneTemplateImport projectId={project.id} onSaved={template => storeTemplate(template, true)} />
                  : <TemplateImport projectId={project.id} onSaved={template => storeTemplate(template, true)} />}
              </>
              : <><p className="muted">Общие шаблоны для всех проектов. «Страницы проекта» показывает использование в открытом сайте.</p>
                  <table><thead><tr><th>Шаблон</th><th>Входной HTML</th><th>Страницы проекта</th><th>Поля</th></tr></thead><tbody>
              {templates.length ? templates.map(template => <tr key={template.id}>
                <td><button className="text-action" onClick={() => openTemplate(template.id)}>{template.name}</button>
                  {template.archived && <div className="muted">Для существующих страниц</div>}</td>
                <td>{template.entry || template.source.split('/').at(-1)}</td>
                <td>{pages?.filter(page => page.template === template.id).length ?? template.page_count}</td><td>{template.fields.length}</td>
              </tr>) : <tr><td colSpan={4}>Добавьте готовый набор или импортируйте HTML-шаблон.</td></tr>}
            </tbody></table></>}
      </>}
      {pages && templates && section === 'content' && (gridTemplate
        ? <>
          {batchIds && <BatchActions projectId={project.id} template={gridTemplate}
            ids={batchIds.filter(id => pages.some(page => page.id === id && page.template === gridTemplate.id))}
            onUpdated={async () => setPages(await api<Page[]>(`${path}pages/`))}
            onClear={() => setBatchIds(undefined)} />}
          <ContentGrid templates={templates} template={gridTemplate} pages={batchIds ? pages.filter(page => batchIds.includes(page.id)) : pages}
            onTemplate={id => { setGridTemplateId(id); setBatchIds(undefined); }}
            onPage={id => openPage(id, 'content')} onPreview={id => openPage(id, 'preview')} />
        </>
        : <p>Импортируйте шаблон и настройте редактируемые поля.</p>)}
      {section === 'settings' && <ProjectEditor project={project} onSaved={updated => {
          onProjectSaved(updated);
          setNotice('Настройки сохранены.');
      }} />}
      {section === 'style' && <ProjectStyleEditor key={`${project.theme}/${project.site_css}`} project={project} onSaved={updated => {
        onProjectSaved(updated);
        setNotice('CSS сайта сохранён.');
      }} />}
      {section === 'site' && <SitePreview project={project} />}
      {plannedSections[section] && <p className="muted">{plannedSections[section]}</p>}
      {deletion && <DeleteDialog title={deletion.title} description={deletion.description}
        onDelete={deletion.run} onClose={() => setDeletion(undefined)} />}
    </main>
  </div>;
}

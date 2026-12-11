import { useEffect, useRef, useState } from 'react';
import { api, projectPath } from '../api';
import type { Project } from '../api';

interface SitePage {
  id: number;
  title: string;
  parent: number | null;
  depth: number;
  path: string;
  published: boolean;
  show_in_menu: boolean;
}

interface SiteMap {
  homepage: number | null;
  pages: SitePage[];
}

export function SitePreview({ project }: { project: Project }) {
  const path = `${projectPath(project.id)}site-preview/`;
  const [site, setSite] = useState<SiteMap>();
  const [history, setHistory] = useState<number[]>([]);
  const [document, setDocument] = useState<{ id: number; html: string }>();
  const [homeChoice, setHomeChoice] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [status, setStatus] = useState('');
  const [width, setWidth] = useState('100%');
  const frame = useRef<HTMLIFrameElement>(null);
  const fragment = useRef('');
  const id = history.at(-1);
  const active = site?.pages.find(page => page.id === id);
  const allowedPages = new Set(site?.pages.map(page => page.id) ?? []);

  useEffect(() => {
    const controller = new AbortController();
    api<SiteMap>(path, 'GET', undefined, controller.signal).then(result => {
      setSite(result);
      if (result.homepage !== null) {
        setHistory([result.homepage]);
        setHomeChoice(result.homepage);
      }
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [path]);

  useEffect(() => {
    if (id === undefined) return;
    const controller = new AbortController();
    setPreviewError('');
    setDocument(undefined);
    api<{ html: string }>(`${path}${id}/`, 'GET', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setDocument({ id, html: result.html }); })
      .catch(cause => { if (!controller.signal.aborted) setPreviewError(cause.message); });
    return () => controller.abort();
  }, [path, id]);

  function scrollToFragment(doc: Document, target: string) {
    if (target) doc.getElementById(target)?.scrollIntoView({ block: 'start' });
    else doc.defaultView?.scrollTo(0, 0);
  }

  function openPage(next: number, anchor = '') {
    if (!allowedPages.has(next)) return;
    if (next === id) {
      const doc = frame.current?.contentDocument;
      if (doc) scrollToFragment(doc, anchor);
      return;
    }
    fragment.current = anchor;
    setHistory(previous => [...previous, next]);
  }

  function connectFrame() {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    scrollToFragment(doc, fragment.current);
    fragment.current = '';
    doc.addEventListener('click', event => {
      const target = event.target instanceof doc.defaultView!.Element ? event.target as Element : null;
      const link = target?.closest('a, area');
      if (!link) return;
      const page = Number(link.getAttribute('data-pf-page'));
      if (page) {
        event.preventDefault();
        openPage(page, link.getAttribute('data-pf-fragment') ?? '');
        return;
      }
      const href = link.getAttribute('href');
      if (href?.startsWith('#')) {
        event.preventDefault();
        try { scrollToFragment(doc, decodeURIComponent(href.slice(1))); }
        catch { scrollToFragment(doc, href.slice(1)); }
      }
    });
  }

  async function saveHome() {
    if (!homeChoice) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await api<SiteMap>(path, 'PUT', { homepage: homeChoice });
      setSite(result);
      setHomeChoice(result.homepage ?? undefined);
      fragment.current = '';
      if (result.homepage !== null) {
        if (result.homepage === id) {
          const response = await api<{ html: string }>(`${path}${id}/`);
          setDocument({ id, html: response.html });
        }
        setHistory([result.homepage]);
      }
      setStatus('Главная страница сохранена.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!site) return <p role={error ? 'alert' : 'status'}>{error || 'Загрузка структуры сайта…'}</p>;
  if (!site.pages.length) return <p>Создайте первую страницу в разделе «Страницы». Здесь появится предпросмотр сайта.</p>;

  return <section className="site-preview">
    <div className="site-preview-tools">
      <button disabled={history.length < 2 || busy} onClick={() => {
        fragment.current = '';
        setHistory(previous => previous.slice(0, -1));
      }}>← Назад</button>
      {site.homepage !== null && <button disabled={busy} onClick={() => openPage(site.homepage!)}>Главная</button>}
      {active && <code className="site-preview-address">{project.domain}{active.path}</code>}
      <label>Ширина <select value={width} onChange={event => setWidth(event.target.value)}>
        <option value="100%">Авто</option><option value="390px">390 px</option><option value="768px">768 px</option><option value="1280px">1280 px</option>
      </select></label>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {status && <p className="notice" role="status">{status}</p>}
    <div className="site-preview-layout">
      <aside className="site-preview-map" aria-label="Структура сайта">
        <div className="site-preview-home">
          <label>Главная страница<select value={homeChoice ?? ''} disabled={busy} onChange={event => setHomeChoice(Number(event.target.value))}>
            {site.pages.filter(page => page.parent === null).map(page => <option key={page.id} value={page.id}>{page.title}</option>)}
          </select></label>
          <button disabled={busy || !homeChoice || homeChoice === site.homepage} onClick={() => void saveHome()}>Назначить главной</button>
        </div>
        <h2>Страницы сайта</h2>
        <ul className="site-preview-tree">
          {site.pages.map(page => <li key={page.id} style={{ paddingLeft: Math.min(page.depth, 7) * 13 }}>
            <button aria-current={id === page.id ? 'page' : undefined} disabled={busy} onClick={() => openPage(page.id)}>
              <span>{page.title}</span>
              <small>{page.path}{page.id === site.homepage ? ' · Главная' : page.show_in_menu ? ' · В меню' : ''}{page.published ? '' : ' · Черновик'}</small>
            </button>
          </li>)}
        </ul>
      </aside>
      <div className="site-preview-canvas">
        {previewError ? <p className="error" role="alert">{previewError}</p>
          : document && document.id === id ? <iframe ref={frame} key={document.id} title={`Сайт: ${active?.title ?? project.name}`}
              sandbox="allow-same-origin" srcDoc={document.html} style={{ width }} onLoad={connectFrame} />
          : <p role="status">Загрузка страницы…</p>}
      </div>
    </div>
  </section>;
}

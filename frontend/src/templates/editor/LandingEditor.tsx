import { useEffect, useMemo, useRef, useState } from 'react';
import { api, projectPath } from '../../api';
import type { EditableField, Page, SiteTemplate } from '../../api';
import {
  availableProperties, blocks, FIELD_DRAG, NODE, NODE_DRAG, nodeValue,
  normalize, properties, readBindings, sectionLabel, SECTIONS, showBindings, suggestLabel,
} from './document';
import type { DocumentData, Mode, Property } from './document';

export function LandingEditor({ projectId, template, pages, onSaved, onBatch }: {
  projectId: number; template: SiteTemplate; pages: Page[];
  onSaved: (template: SiteTemplate) => void; onBatch: (template: SiteTemplate) => void;
}) {
  const [draft, setDraft] = useState<DocumentData>();
  const [rawHtml, setRawHtml] = useState('');
  const [mode, setMode] = useState<Mode>('markup');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [nodeId, setNodeId] = useState('');
  const [fieldKey, setFieldKey] = useState('');
  const [property, setProperty] = useState<Property>('text');
  const [pageId, setPageId] = useState('');
  const [width, setWidth] = useState('100%');
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [treeFilter, setTreeFilter] = useState('');
  const [showEditable, setShowEditable] = useState(true);
  const [drag, setDrag] = useState<{ type: 'field' | 'node'; id: string }>();
  const frame = useRef<HTMLIFrameElement>(null);
  const dropFieldRef = useRef<(key: string, id: string) => void>(() => {});
  const selectNodeRef = useRef<(id: string) => void>(() => {});
  const previousFields = useRef(new Map<string, string>());
  const path = `${projectPath(projectId)}templates/${template.id}/editor/`;

  useEffect(() => {
    const controller = new AbortController();
    api<DocumentData>(path, 'GET', undefined, controller.signal).then(data => {
      const html = normalize(data.html);
      setDraft({ ...data, html });
      setRawHtml(html);
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [path]);

  useEffect(() => {
    if (!draft || mode === 'html') return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api<{ preview: string }>(`${path}preview/`, 'POST', { ...draft, page: pageId }, controller.signal)
        .then(data => { if (!controller.signal.aborted) { setPreview(data.preview); setPreviewError(''); } })
        .catch(cause => { if (!controller.signal.aborted) setPreviewError(cause.message); });
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [draft, mode, pageId, path]);

  const dom = useMemo(() => draft ? new DOMParser().parseFromString(draft.html, 'text/html') : undefined, [draft?.html]);
  const nodes = useMemo(() => new Map(Array.from(dom?.querySelectorAll(`[${NODE}]`) ?? [])
    .map(element => [element.getAttribute(NODE)!, element])), [dom]);
  const selectedNode = nodes.get(nodeId);
  const selectedSection = selectedNode?.closest(SECTIONS);
  const selectedSectionId = selectedSection?.getAttribute(NODE);
  const selectedField = draft?.fields.find(field => field.key === fieldKey);
  const bindings = draft?.bindings ?? [];
  const editableNodes = new Set(bindings.map(binding => binding.node));
  const selectedBindings = bindings.filter(binding => binding.node === nodeId);
  const targets = new Map<string, number>();
  for (const binding of bindings) {
    const key = `${binding.node}:${binding.property}`;
    targets.set(key, (targets.get(key) ?? 0) + 1);
  }
  const conflicts = [...targets.values()].filter(count => count > 1).length;
  const firstConflict = bindings.find(binding => (targets.get(`${binding.node}:${binding.property}`) ?? 0) > 1);

  function highlight(scroll = false) {
    const doc = frame.current?.contentDocument;
    if (!doc || !doc.body) return;
    const ids = new Set(fieldKey ? bindings.filter(item => item.field === fieldKey).map(item => item.node) : nodeId ? [nodeId] : []);
    doc.querySelectorAll('[data-pf-highlight]').forEach(element => element.removeAttribute('data-pf-highlight'));
    doc.querySelectorAll('[data-pf-section]').forEach(element => element.removeAttribute('data-pf-section'));
    if (mode !== 'markup') return;
    if (!doc.getElementById('pageforge-editor-highlight')) {
      const style = doc.createElement('style');
      style.id = 'pageforge-editor-highlight';
      style.textContent = '[data-pf-editable] { outline: 1px dashed #087756 !important; outline-offset: -1px !important; }'
        + '[data-pf-section] { outline: 2px dashed #2761db !important; outline-offset: -2px !important; }'
        + '[data-pf-highlight], [data-pf-drop] { outline: 2px solid #2761db !important; outline-offset: -2px !important; }';
      doc.head.append(style);
    }
    for (const element of doc.querySelectorAll(`[${NODE}]`)) {
      element.toggleAttribute('data-pf-editable', showEditable && editableNodes.has(element.getAttribute(NODE)!));
      if (selectedSectionId && element.getAttribute(NODE) === selectedSectionId) element.setAttribute('data-pf-section', '');
    }
    const matches = [...doc.querySelectorAll(`[${NODE}]`)].filter(element => ids.has(element.getAttribute(NODE)!));
    matches.forEach(element => element.setAttribute('data-pf-highlight', ''));
    if (scroll) matches[0]?.scrollIntoView({ block: 'nearest' });
  }

  useEffect(() => { highlight(true); }, [nodeId, fieldKey, mode, draft?.bindings, showEditable, selectedSectionId]);
  useEffect(() => {
    if (nodeId) window.document.querySelector('.layout-outline [aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [nodeId, collapsed]);

  function connectFrame() {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    highlight();
    doc.addEventListener('click', event => {
      const target = event.target instanceof doc.defaultView!.Element ? event.target as Element : null;
      if (mode === 'markup') {
        event.preventDefault();
        const id = target?.closest(`[${NODE}]`)?.getAttribute(NODE);
        if (id && nodes.has(id)) {
          selectNodeRef.current(id);
        }
      } else {
        const href = target?.closest('a')?.getAttribute('href');
        if (href?.startsWith('#')) {
          event.preventDefault();
          const id = href.slice(1);
          doc.getElementById(id)?.scrollIntoView({ block: 'start' });
        }
      }
    });
    if (mode === 'markup') {
      function targetNode(event: DragEvent) {
        const element = event.target instanceof doc!.defaultView!.Element ? event.target as Element : null;
        return element?.closest(`[${NODE}]`);
      }
      doc.addEventListener('dragover', event => {
        if (!event.dataTransfer?.types.includes(FIELD_DRAG)) return;
        const node = targetNode(event);
        doc.querySelector('[data-pf-drop]')?.removeAttribute('data-pf-drop');
        if (node && availableProperties(node).length) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          node.setAttribute('data-pf-drop', '');
        }
      });
      doc.addEventListener('dragleave', event => targetNode(event)?.removeAttribute('data-pf-drop'));
      doc.addEventListener('drop', event => {
        const key = event.dataTransfer?.getData(FIELD_DRAG);
        const id = targetNode(event)?.getAttribute(NODE);
        doc.querySelector('[data-pf-drop]')?.removeAttribute('data-pf-drop');
        if (!key || !id) return;
        event.preventDefault();
        dropFieldRef.current(key, id);
        setDrag(undefined);
      });
    }
  }

  function change(patch: Partial<DocumentData>) {
    setDraft(previous => previous ? { ...previous, ...patch } : previous);
    setDirty(true);
    setNotice('');
  }

  function selectNode(id: string) {
    setNodeId(id);
    setFieldKey('');
    setProperty(availableProperties(nodes.get(id))[0] ?? 'text');
    revealNode(id);
  }

  function revealNode(id: string) {
    const ancestors: string[] = [];
    for (let parent = nodes.get(id)?.parentElement; parent; parent = parent.parentElement) {
      const key = parent.getAttribute(NODE);
      if (key) ancestors.push(key);
    }
    setCollapsed(previous => {
      if (!ancestors.some(key => previous.has(key))) return previous;
      return new Set([...previous].filter(key => !ancestors.includes(key)));
    });
  }
  selectNodeRef.current = selectNode;

  function setSource(id: string, prop: Property, key: string) {
    const target = `${id}:${prop}`;
    const existing = bindings.find(item => item.node === id && item.property === prop);
    if (!key && existing) previousFields.current.set(target, existing.field);
    if (key) previousFields.current.set(target, key);
    const other = bindings.filter(item => item.node !== id || item.property !== prop);
    change({ bindings: key ? [...other, { node: id, property: prop, field: key }] : other });
  }

  function createField(prop: Property) {
    if (!selectedNode || !draft || selectedBindings.some(item => item.property === prop)) return;
    const previous = previousFields.current.get(`${nodeId}:${prop}`);
    if (previous && draft.fields.some(field => field.key === previous)) {
      setSource(nodeId, prop, previous);
      return;
    }
    const label = suggestLabel(selectedNode, prop);
    const keyBase = prop;
    let suffix = 1;
    while (draft.fields.some(item => item.key === `${keyBase}_${suffix}`)) suffix++;
    const key = `${keyBase}_${suffix}`;
    const field = { id: -draft.fields.length - 1, key, label, default: nodeValue(selectedNode, prop) };
    change({ fields: [...draft.fields, field], bindings: [...bindings, { node: nodeId, field: key, property: prop }] });
    setFieldKey(key);
  }

  function dropField(key: string, id: string) {
    const allowed = availableProperties(nodes.get(id));
    if (!draft?.fields.some(field => field.key === key) || !allowed.length) return;
    const original = bindings.find(binding => binding.field === key)?.property;
    const prop = (id === nodeId && allowed.includes(property) ? property : allowed.find(item => item === original)) ?? allowed[0];
    setNodeId(id);
    setProperty(prop);
    setFieldKey(key);
    revealNode(id);
    if (bindings.some(binding => binding.node === id && binding.property === prop)) {
      setError('Это свойство уже заполняется. Выберите нужное поле в списке справа, чтобы заменить его.');
      return;
    }
    setError('');
    setSource(id, prop, key);
  }
  dropFieldRef.current = dropField;

  function reorderField(source: string, target: string, after: boolean) {
    if (!draft || source === target) return;
    const field = draft.fields.find(item => item.key === source);
    if (!field) return;
    const fields = draft.fields.filter(item => item.key !== source);
    const index = fields.findIndex(item => item.key === target);
    if (index < 0) return;
    fields.splice(index + Number(after), 0, field);
    change({ fields });
  }

  function moveNode(source: string, target: string, after: boolean) {
    if (!draft || source === target) return;
    const document = new DOMParser().parseFromString(draft.html, 'text/html');
    const elements = new Map([...document.querySelectorAll(`[${NODE}]`)].map(node => [node.getAttribute(NODE), node]));
    const item = elements.get(source);
    const sibling = elements.get(target);
    if (!item || !sibling || !document.body.contains(item) || item === document.body ||
        sibling === document.body || item.parentElement !== sibling.parentElement) {
      setError('Блоки можно переставлять внутри одной секции.');
      return;
    }
    if (after) sibling.after(item);
    else sibling.before(item);
    setError('');
    change({ html: normalize(document.documentElement.outerHTML) });
    selectNode(source);
  }

  function addBlock(type: keyof typeof blocks) {
    if (!draft) return;
    const document = new DOMParser().parseFromString(draft.html, 'text/html');
    const node = [...document.querySelectorAll(`[${NODE}]`)].find(item => item.getAttribute(NODE) === nodeId);
    const block = document.createRange().createContextualFragment(blocks[type].html).firstElementChild!;
    const id = crypto.randomUUID();
    block.setAttribute(NODE, id);
    const section = node?.closest('main, section, article, aside, header, footer, body') ?? document.body;
    if (type === 'section') (document.querySelector('main') ?? document.body).append(block);
    else if (node?.parentElement === section) node.after(block);
    else section.append(block);
    change({ html: normalize(document.documentElement.outerHTML) });
    setNodeId(id);
    setFieldKey('');
    setProperty(availableProperties(block)[0] ?? 'text');
  }

  function editField(key: string, patch: Partial<EditableField>) {
    if (draft) change({ fields: draft.fields.map(field => field.key === key ? { ...field, ...patch } : field) });
  }

  function editOriginal(prop: Property, value: string) {
    if (!draft || !selectedNode) return;
    const document = new DOMParser().parseFromString(draft.html, 'text/html');
    const item = [...document.querySelectorAll(`[${NODE}]`)].find(node => node.getAttribute(NODE) === nodeId);
    if (!item) return;
    if (prop === 'text') item.textContent = value;
    else if (value) item.setAttribute(prop, value);
    else item.removeAttribute(prop);
    change({ html: `<!doctype html>\n${document.documentElement.outerHTML}` });
  }

  function switchMode(next: Mode) {
    if (!draft) return;
    if (next === mode) return;
    if (mode === 'html' && !applyHtml()) return;
    if (next === 'html') setRawHtml(showBindings(draft.html, bindings));
    setMode(next);
  }

  function applyHtml() {
    if (!rawHtml.trim()) {
      setError('HTML не может быть пустым.');
      return false;
    }
    const next = readBindings(rawHtml, bindings);
    if (next.bindings.some(binding => !draft?.fields.some(field => field.key === binding.field))) {
      setError('В HTML указан ключ поля, которого нет в шаблоне.');
      return false;
    }
    if (next.html !== draft?.html || JSON.stringify(next.bindings) !== JSON.stringify(bindings)) change(next);
    setRawHtml(showBindings(next.html, next.bindings));
    setError('');
    return true;
  }

  async function save(andBatch = false) {
    if (!draft) return;
    const pendingHtml = mode === 'html' ? rawHtml : draft.html;
    if (!pendingHtml.trim()) {
      setError('HTML не может быть пустым.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const edited = mode === 'html' ? readBindings(pendingHtml, bindings) : { html: normalize(pendingHtml), bindings };
      const saved = await api<DocumentData>(path, 'PUT', { ...draft, ...edited });
      setDraft(saved);
      setRawHtml(showBindings(saved.html, saved.bindings));
      setDirty(false);
      setNotice('Шаблон сохранён.');
      onSaved(saved);
      if (andBatch) onBatch(saved);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!draft) return <p role={error ? 'alert' : 'status'}>{error || 'Загрузка редактора…'}</p>;
  const meta = [...nodes].filter(([, node]) => node.localName === 'title' || node.localName === 'meta');
  const children = new Map<string | null, [string, Element][]>();
  for (const [id, node] of nodes) {
    if (node.closest('head, script, style') || node.matches('html, body')) continue;
    const parent = node.parentElement?.matches('html, body') ? null : node.parentElement?.getAttribute(NODE) ?? null;
    const siblings = children.get(parent) ?? [];
    siblings.push([id, node]);
    children.set(parent, siblings);
  }
  function treeButton(id: string, node: Element, depth = 0) {
    const sameField = fieldKey && bindings.some(binding => binding.field === fieldKey && binding.node === id);
    const group = node.matches(SECTIONS);
    const label = group ? sectionLabel(node) : `${node.localName}${node.id ? `#${node.id}` : ''}${node.getAttribute('name') ? ` · ${node.getAttribute('name')}` : ''}`;
    const text = Array.from(node.childNodes).filter(child => child.nodeType === 3).map(child => child.textContent?.trim()).join(' ').trim().slice(0, 70);
    const descendants = children.get(id) ?? [];
    const filtering = Boolean(treeFilter.trim());
    const nested = (filtering || !collapsed.has(id))
      ? descendants.map(([childId, element]) => treeButton(childId, element, depth + 1)).filter(Boolean) : [];
    if (filtering && !nested.length && !`${label} ${text}`.toLowerCase().includes(treeFilter.trim().toLowerCase())) return null;
    const movable = mode === 'markup' && !!node.closest('body') && node.localName !== 'body';
    return <div key={id} className={group ? 'outline-section' : undefined} data-current-section={group && id === selectedSectionId || undefined}>
      <div className="outline-row" style={{ paddingLeft: Math.min(depth * 10, 55) }}>
        {descendants.length ? <button type="button" className="outline-toggle" aria-expanded={!collapsed.has(id)}
          aria-label={`${collapsed.has(id) ? 'Развернуть' : 'Свернуть'} ${label}`}
          disabled={filtering} onClick={() => setCollapsed(previous => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })}>{collapsed.has(id) && !filtering ? '▸' : '▾'}</button> : <span className="outline-toggle" />}
        <button aria-current={nodeId === id ? 'true' : undefined} className={sameField ? 'bound-node' : undefined}
      onClick={() => selectNode(id)}
      draggable={movable}
      onDragStart={event => {
        if (!movable) return;
        event.dataTransfer.setData(NODE_DRAG, id);
        event.dataTransfer.effectAllowed = 'move';
        setDrag({ type: 'node', id });
      }}
      onDragEnd={() => setDrag(undefined)}
      onDragOver={event => {
        if ((event.dataTransfer.types.includes(FIELD_DRAG) && availableProperties(node).length)
            || (event.dataTransfer.types.includes(NODE_DRAG) && movable)) event.preventDefault();
      }}
      onDrop={event => {
        event.preventDefault();
        const key = event.dataTransfer.getData(FIELD_DRAG);
        const source = event.dataTransfer.getData(NODE_DRAG);
        const rect = event.currentTarget.getBoundingClientRect();
        if (key) dropField(key, id);
        else if (source && movable) moveNode(source, id, event.clientY > rect.top + rect.height / 2);
        setDrag(undefined);
      }}>
      {showEditable && editableNodes.has(id) && <span className="editable-mark" title="Заполняется из таблицы" aria-label="Изменяемый элемент">✓ </span>}
          {group ? <strong>{label}</strong> : <code>{label}</code>}
          {text && <small>{text}</small>}
          {group && !!descendants.length && <small>Внутри: {descendants.length}</small>}
        </button>
      </div>
      {nested}
    </div>;
  }

  return <section className="landing-editor">
    <fieldset className="landing-controls" disabled={saving}>
      <label>Название<input value={draft.name} maxLength={150} onChange={event => change({ name: event.target.value })} /></label>
      <div className="landing-tabs" role="group" aria-label="Режим редактора">
        {([['markup', 'Разметка'], ['preview', 'Просмотр'], ['html', 'HTML']] as const).map(([key, label]) =>
          <button key={key} aria-pressed={mode === key} onClick={() => switchMode(key)}>{label}</button>)}
      </div>
      <label>Тестовая страница<select value={pageId} onChange={event => setPageId(event.target.value)}>
        <option value="">Значения по умолчанию</option>
        {pages.filter(page => page.template === template.id).map(page => <option key={page.id} value={page.id}>{page.title}</option>)}
      </select></label>
      <label>Ширина<select value={width} onChange={event => setWidth(event.target.value)}>
        <option value="100%">Авто</option><option value="390px">390 px</option><option value="768px">768 px</option><option value="1280px">1280 px</option>
      </select></label>
      <button className="primary" onClick={() => void save()}>{saving ? 'Сохранение…' : 'Сохранить'}</button>
      {!template.archived && <button onClick={() => dirty ? void save(true) : onBatch(draft)}>Создать страницы</button>}
    </fieldset>
    {mode === 'markup' && <div className="constructor-tools" aria-label="Инструменты макета">
      <span>Добавить</span>
      {(Object.keys(blocks) as (keyof typeof blocks)[]).map(type =>
        <button key={type} disabled={saving} onClick={() => addBlock(type)}>+ {blocks[type].label}</button>)}
      <label><input type="checkbox" checked={showEditable} onChange={event => setShowEditable(event.target.checked)} />
        Показать изменяемые элементы</label>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {firstConflict && <div className="filter">
      <span className="error" role="status">Два или больше полей заполняют одно и то же свойство. Таких мест: {conflicts}.</span>
      <button onClick={() => {
        if (mode === 'html' && !applyHtml()) return;
        const node = nodes.get(firstConflict.node);
        if (node) {
          setMode('markup');
          selectNode(firstConflict.node);
          setProperty(firstConflict.property);
        } else {
          setMode('markup');
          setNodeId('');
          setFieldKey(firstConflict.field);
        }
      }}>Показать первое место</button>
    </div>}
    {mode === 'html' ? <div className="landing-html">
      <label htmlFor="landing-source">Рабочая копия HTML</label>
      <textarea id="landing-source" spellCheck={false} value={rawHtml} onChange={event => { setRawHtml(event.target.value); setDirty(true); }} />
      <button onClick={applyHtml}>Применить HTML</button>
    </div> : <div className="landing-columns">
      <aside className="landing-panel landing-sidebar">
        <section className="layout-outline">
          <h3>Структура страницы</h3>
          <input type="search" aria-label="Поиск элемента" placeholder="Найти элемент" value={treeFilter} onChange={event => setTreeFilter(event.target.value)} />
          <div className="landing-tree">
            {(children.get(null) ?? []).map(([id, node]) => treeButton(id, node))}
            {!!meta.length && <details className="outline-metadata" open={treeFilter.trim() || selectedNode?.closest('head') ? true : undefined}>
              <summary>Метаданные</summary>
              {meta.map(([id, node]) => treeButton(id, node))}
            </details>}
          </div>
        </section>
        <section className="landing-tree column-list">
          <h3>Колонки таблицы</h3>
          {mode === 'markup' && !!draft.fields.length && <small className="muted">Можно перетащить на макет.</small>}
          {draft.fields.map(field => {
            const list = bindings.filter(binding => binding.field === field.key);
            const active = list.filter(binding => nodes.has(binding.node));
            const broken = list.length - active.length;
            const invalid = !active.length || broken > 0 || active.some(item => (targets.get(`${item.node}:${item.property}`) ?? 0) > 1);
            return <button key={field.key} aria-current={fieldKey === field.key ? 'true' : undefined}
              draggable={mode === 'markup'}
              onDragStart={event => {
                event.dataTransfer.setData(FIELD_DRAG, field.key);
                event.dataTransfer.effectAllowed = 'copyMove';
                setDrag({ type: 'field', id: field.key });
              }}
              onDragEnd={() => setDrag(undefined)}
              onDragOver={event => {
                if (event.dataTransfer.types.includes(FIELD_DRAG)) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                }
              }}
              onDrop={event => {
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                reorderField(event.dataTransfer.getData(FIELD_DRAG), field.key, event.clientY > rect.top + rect.height / 2);
                setDrag(undefined);
              }}
              onClick={() => {
              const first = active[0];
              if (first) { setNodeId(first.node); setProperty(first.property); revealNode(first.node); }
              else setNodeId('');
              setFieldKey(field.key);
            }}>{field.label}<small>{active.length ? `Заполняет мест: ${active.length}` : 'Пока ничего не заполняет'}
              {broken ? ` · удалено мест: ${broken}` : ''}{invalid && active.length > 0 && !broken ? ' · есть конфликт' : ''}</small></button>;
          })}
          {!draft.fields.length && <p>Поставьте галочку у свойства, чтобы добавить колонку.</p>}
        </section>
      </aside>
      <div className={`landing-canvas${drag?.type === 'field' ? ' accepting-field' : ''}`}>
        {mode === 'markup' && selectedSection && <div className="canvas-section-label">{sectionLabel(selectedSection)}</div>}
        {previewError && <p className="error" role="alert">{previewError}</p>}
        {preview ? <iframe ref={frame} key={mode} title="Лендинг" sandbox="allow-same-origin" srcDoc={preview}
          style={{ width }} onLoad={connectFrame} /> : !previewError && <p role="status">Загрузка лендинга…</p>}
      </div>
      <aside className="landing-panel inspector">
        <h3>Выбранный элемент</h3>
        {selectedNode && <><code>&lt;{selectedNode.localName}&gt;</code>
          {!availableProperties(selectedNode).length && <p className="muted">Выберите заголовок, текст, ссылку или картинку внутри этого блока.</p>}
          {availableProperties(selectedNode).map(prop => {
            const matches = selectedBindings.filter(item => item.property === prop);
            const field = draft.fields.find(item => item.key === matches[0]?.field);
            return <div className="property-card" key={prop} onFocus={() => setProperty(prop)}>
              <label className="property-toggle"><input type="checkbox" disabled={saving || mode !== 'markup'} checked={!!matches.length}
                onChange={event => {
                  setProperty(prop);
                  if (event.target.checked) createField(prop);
                  else setSource(nodeId, prop, '');
                }} />{properties[prop]}</label>
              <small className="muted">{field ? 'Берётся из таблицы' : 'Одинаково на всех страницах'}</small>
              {matches.length > 1 && <p className="error">Выберите одно поле для этого свойства.</p>}
              <label>Колонка<select aria-label={`Колонка: ${properties[prop]}`} disabled={saving || mode !== 'markup'}
                value={matches.length > 1 ? '__choose' : field?.key ?? ''}
                onChange={event => setSource(nodeId, prop, event.target.value)}>
                {matches.length > 1 && <option value="__choose" disabled>Выберите одно поле</option>}
                <option value="">Взять из шаблона</option>
                {draft.fields.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
              </select></label>
              {field && matches.length === 1
                ? <>
                  <label>Название колонки<input value={field.label} disabled={saving || mode !== 'markup'} maxLength={150}
                    onChange={event => editField(field.key, { label: event.target.value })} /></label>
                  <label>Если ячейка ещё не заполнена<textarea value={field.default} disabled={saving || mode !== 'markup'}
                    onChange={event => editField(field.key, { default: event.target.value })} /></label>
                </>
                : <label>Значение в шаблоне<textarea value={nodeValue(selectedNode, prop)}
                    disabled={saving || mode !== 'markup' || matches.length > 1}
                    onChange={event => editOriginal(prop, event.target.value)} /></label>}
            </div>;
          })}
        </>}
        {!selectedNode && !selectedField && <>
          <p>Выберите элемент и отметьте галочкой, что должно меняться на разных страницах.</p>
        </>}
        {selectedField && !selectedNode && <div className="binding-row">
          <label>Название поля<input value={selectedField.label} maxLength={150} onChange={event => editField(selectedField.key, { label: event.target.value })} /></label>
          <label>Значение по умолчанию<textarea value={selectedField.default} onChange={event => editField(selectedField.key, { default: event.target.value })} /></label>
          {bindings.filter(item => item.field === selectedField.key && !nodes.has(item.node)).map((item, index) =>
            <button key={index} onClick={() => change({ bindings: bindings.filter(binding => binding !== item) })}>Очистить удалённое место · {properties[item.property]}</button>)}
        </div>}
      </aside>
    </div>}
  </section>;
}

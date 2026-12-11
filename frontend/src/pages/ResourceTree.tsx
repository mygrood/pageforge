import { useState } from 'react';
import type { Page } from '../api';

interface Props {
  pages: Page[];
  selectedId?: number;
  onSelect: (id: number) => void;
  onCreate: () => void;
}

// Из ResourceSidebar исходного прототипа сохранены ветви, раскрытие и выбор страницы.
export function ResourceTree({ pages, selectedId, onSelect, onCreate }: Props) {
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState('');
  const branches = new Map<number | null, Page[]>();
  for (const page of pages) {
    const siblings = branches.get(page.parent) ?? [];
    siblings.push(page);
    branches.set(page.parent, siblings);
  }
  const search = query.trim().toLocaleLowerCase('ru');

  function toggle(id: number) {
    setCollapsed(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function item(page: Page) {
    return <button type="button" className="tree-label" aria-current={page.id === selectedId ? 'page' : undefined}
      onClick={() => onSelect(page.id)} title={page.path}>
      {page.title}<small>{page.path}</small>
    </button>;
  }

  function branch(parent: number | null) {
    return <ul className="tree">{branches.get(parent)?.map(page => {
      const hasChildren = branches.has(page.id);
      const expanded = !collapsed.has(page.id);
      return <li key={page.id}>
        <div className="tree-row">
          {hasChildren
            ? <button className="disclosure" type="button" aria-expanded={expanded}
                aria-label={`${expanded ? 'Свернуть' : 'Раскрыть'} ${page.title}`}
                onClick={() => toggle(page.id)}>{expanded ? '▾' : '▸'}</button>
            : <span className="disclosure" />}
          {item(page)}
        </div>
        {hasChildren && expanded && branch(page.id)}
      </li>;
    })}</ul>;
  }

  const matches = search ? pages.filter(page => `${page.title} ${page.path}`.toLocaleLowerCase('ru').includes(search)) : [];
  return <aside className="explorer">
    <div className="bar"><strong>Дерево ресурсов</strong><button onClick={onCreate}>+ Страница</button></div>
    <label className="search">Поиск по дереву<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
    {search
      ? matches.length ? <ul className="tree">{matches.map(page => <li key={page.id}>{item(page)}</li>)}</ul> : <p>Ничего не найдено.</p>
      : pages.length ? branch(null) : <p>Страниц пока нет.</p>}
  </aside>;
}

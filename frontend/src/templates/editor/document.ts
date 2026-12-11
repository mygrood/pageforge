import type { SiteTemplate } from '../../api';

export const NODE = 'data-pf-id';
export const properties = { text: 'Текст', src: 'Изображение', alt: 'Описание изображения', href: 'Адрес ссылки', content: 'Значение метатега' };
export const FIELD_DRAG = 'application/x-pageforge-field';
export const NODE_DRAG = 'application/x-pageforge-node';
export const SECTIONS = 'section, article, header, footer, aside, main > div, body > div';
export const blocks = {
  section: { label: 'Секция', html: '<section><h2>Новая секция</h2><p>Описание секции</p></section>' },
  heading: { label: 'Заголовок', html: '<h2>Новый заголовок</h2>' },
  text: { label: 'Текст', html: '<p>Новый текст</p>' },
  button: { label: 'Кнопка-ссылка', html: '<a href="#">Подробнее</a>' },
  image: { label: 'Изображение', html: '<img alt="Новое изображение">' },
};
export type Property = keyof typeof properties;
export type Binding = { node: string; property: Property; field: string };
export type DocumentData = SiteTemplate & { html: string; bindings: Binding[] };
export type Mode = 'markup' | 'preview' | 'html';

const bindingProperties = Object.keys(properties) as Property[];

export function normalize(html: string) {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const seen = new Set<string>();
  for (const node of document.querySelectorAll('*')) {
    let key = node.getAttribute(NODE) ?? '';
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(key) || seen.has(key)) {
      key = crypto.randomUUID();
      node.setAttribute(NODE, key);
    }
    seen.add(key);
  }
  return `<!doctype html>\n${document.documentElement.outerHTML}`;
}

export function availableProperties(node?: Element): Property[] {
  if (!node) return [];
  switch (node.localName) {
    case 'img': return ['src', 'alt'];
    case 'a': return ['text', 'href'];
    case 'meta': return ['content'];
    case 'input': return node.getAttribute('type') === 'image' ? ['src', 'alt'] : [];
    case 'html': case 'head': case 'body': case 'link': case 'style': case 'script': return [];
    default: return [...node.children].every(child => child.matches('span, strong, b, em, i, u, br, small, mark')) ? ['text'] : [];
  }
}

export function suggestLabel(node: Element, property: Property) {
  if (node.localName === 'title') return 'Meta title';
  if (node.localName === 'meta') return node.getAttribute('name') === 'description' ? 'Meta description' : 'Метаданные';
  if (/^h[1-6]$/.test(node.localName)) return 'Заголовок';
  if (node.localName === 'button') return 'Текст кнопки';
  if (property === 'href') return 'Ссылка';
  if (property === 'src') return 'Изображение';
  if (property === 'alt') return 'Подпись изображения';
  return 'Текст';
}

export function nodeValue(node: Element, property: Property) {
  return property === 'text' ? node.textContent ?? '' : node.getAttribute(property) ?? '';
}

export function sectionLabel(node: Element): string {
  const names: Record<string, string> = { section: 'Секция', article: 'Блок', header: 'Шапка', footer: 'Подвал', aside: 'Боковой блок', div: 'Блок' };
  const title = node.getAttribute('aria-label') || node.querySelector(':scope > h1, :scope > h2, :scope > h3')?.textContent?.trim() || node.id;
  return title ? `${names[node.localName]} · ${title.slice(0, 65)}` : names[node.localName];
}

export function showBindings(html: string, bindings: Binding[]) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const byTarget = new Map<string, string[]>();
  for (const binding of bindings) {
    const target = `${binding.node}:${binding.property}`;
    const fields = byTarget.get(target) ?? [];
    fields.push(binding.field);
    byTarget.set(target, fields);
  }
  for (const node of doc.querySelectorAll(`[${NODE}]`)) {
    const id = node.getAttribute(NODE);
    for (const property of bindingProperties) {
      const attribute = `data-pf-bind-${property}`;
      const names = byTarget.get(`${id}:${property}`);
      if (names?.length) node.setAttribute(attribute, names.join(' '));
      else node.removeAttribute(attribute);
    }
  }
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

export function readBindings(raw: string, previous: Binding[]) {
  const doc = new DOMParser().parseFromString(normalize(raw), 'text/html');
  const ids = new Set<string>();
  const bindings: Binding[] = [];
  for (const node of doc.querySelectorAll(`[${NODE}]`)) {
    const id = node.getAttribute(NODE)!;
    ids.add(id);
    for (const property of bindingProperties) {
      const attribute = `data-pf-bind-${property}`;
      const names = new Set((node.getAttribute(attribute) ?? '').trim().split(/\s+/).filter(Boolean));
      for (const field of names) bindings.push({ node: id, property, field });
      node.removeAttribute(attribute);
    }
  }
  return {
    html: `<!doctype html>\n${doc.documentElement.outerHTML}`,
    bindings: [...bindings, ...previous.filter(binding => !ids.has(binding.node))],
  };
}

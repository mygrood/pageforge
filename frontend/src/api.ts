export interface Project {
  id: number;
  name: string;
  domain: string;
  description: string;
  theme: '' | 'light' | 'dark' | 'warm';
  site_css: string;
}

export interface EditableField {
  id: number;
  key: string;
  label: string;
  default: string;
}

export interface SiteTemplate {
  id: number;
  name: string;
  source: string;
  stylesheet: string;
  fields: EditableField[];
  entry: string;
  page_count: number;
  library_key: string | null;
  archived: boolean;
}

export interface Page {
  id: number;
  parent: number | null;
  template: number;
  title: string;
  slug: string;
  path: string;
  depth: number;
  position: number;
  published: boolean;
  show_in_menu: boolean;
  meta_title: string;
  meta_description: string;
  values: Record<string, string>;
}

const labels: Record<string, string> = {
  name: 'Название', domain: 'Домен', description: 'Описание', title: 'Заголовок',
  parent: 'Родитель', template: 'Шаблон', slug: 'Адресный сегмент', source: 'HTML',
  stylesheet: 'CSS', key: 'Ключ', label: 'Подпись', default: 'Значение по умолчанию',
  position: 'Порядок', meta_title: 'Meta title', meta_description: 'Meta description',
};

export const projectPath = (id: number) => `/projects/${id}/`;

export async function api<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<T> {
  const token = document.querySelector<HTMLMetaElement>('meta[name="pageforge-token"]')?.content ?? '';
  const headers = new Headers({ 'X-Pageforge-Token': token });
  const multipart = data instanceof FormData;
  if (data !== undefined && !multipart) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api${path}`, {
    method, headers, signal, cache: 'no-store',
    body: multipart ? data : JSON.stringify(data),
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message = result && Object.entries(result).map(([field, errors]) => {
      const text = Array.isArray(errors) ? errors.join(' ') : String(errors);
      return labels[field] ? `${labels[field]} — ${text}` : text;
    }).join('\n');
    throw new Error(message || `Ошибка локального сервера (${response.status}).`);
  }
  return result as T;
}

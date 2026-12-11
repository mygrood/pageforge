import type { Page, SiteTemplate } from '../api';

export function ContentGrid({ templates, template, pages, onTemplate, onPage, onPreview }: {
  templates: SiteTemplate[]; template: SiteTemplate; pages: Page[];
  onTemplate: (id: number) => void; onPage: (id: number) => void; onPreview: (id: number) => void;
}) {
  const rows = pages.filter(page => page.template === template.id);
  return <>
    <label className="filter">Шаблон<select value={template.id} onChange={event => onTemplate(Number(event.target.value))}>
      {templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <div className="scroll"><table>
      <thead><tr><th>Страница</th><th>Статус</th>{template.fields.map(field => <th key={field.id}>{field.label}</th>)}<th>Действия</th></tr></thead>
      <tbody>{rows.length ? rows.map(page => <tr key={page.id}>
        <td><button className="text-action" onClick={() => onPage(page.id)}>{page.title}</button></td>
        <td>{page.published ? 'Опубликована' : 'Черновик'}</td>
        {template.fields.map(field => <td key={field.id}><div className="cell-text">{page.values[field.key] ?? field.default}</div></td>)}
        <td><button className="text-action" aria-label={`Предпросмотр: ${page.title}`} onClick={() => onPreview(page.id)}>Предпросмотр</button></td>
      </tr>) : <tr><td colSpan={template.fields.length + 3}>У шаблона пока нет страниц.</td></tr>}</tbody>
    </table></div>
  </>;
}

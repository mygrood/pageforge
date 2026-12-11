from collections import defaultdict
import logging

from django.db import transaction

from .models import Page, Project, SiteTemplate

logger = logging.getLogger(__name__)


def delete_template_files_after_commit(templates: list[SiteTemplate]) -> None:
    delete_files_after_commit([file for template in templates for file in (template.source, template.stylesheet, template.bundle)])


def delete_files_after_commit(files) -> None:
    def clean_up():
        for file in files:
            if not file:
                continue
            try:
                file.storage.delete(file.name)
            except OSError:
                logger.exception("Не удалось удалить файл %s", file.name)

    transaction.on_commit(clean_up)


def resource_tree(project: Project) -> list[dict]:
    children = defaultdict(list)
    for page in project.pages.all():
        children[page.parent_id].append(page)
    rows = []
    stack = [(page, 0, "") for page in reversed(children[None])]
    while stack:
        page, depth, prefix = stack.pop()
        path = f"{prefix}/{page.slug}"
        rows.append({"page": page, "depth": depth, "path": path})
        stack.extend((child, depth + 1, path) for child in reversed(children[page.pk]))
    return rows


def site_structure(project: Project):
    rows = resource_tree(project)
    roots = [row for row in rows if row["page"].parent_id is None]
    home = next((row["page"] for row in roots if row["page"].pk == project.homepage_id), None)
    if home is None and roots:
        home = next((row["page"] for row in roots if row["page"].slug == "home"), roots[0]["page"])
    for row in rows:
        row["site_path"] = "/" if home and row["page"].pk == home.pk else f'{row["path"]}/'
    return home, rows


def render_preview(page: Page, *, site=None) -> str:
    from .template_library.editor import editor_preview, load_document

    html, bindings = load_document(page.template)
    return editor_preview(page.template, html, bindings, list(page.template.fields.all()), page.project, page, site=site)

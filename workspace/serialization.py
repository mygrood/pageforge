from .models import Page
from .template_library.catalog import LEGACY_LAYOUT_KEYS


def project_data(project):
    return {
        "id": project.pk, "name": project.name, "domain": project.domain, "description": project.description,
        "theme": project.theme, "site_css": project.site_css.name,
    }


def template_data(template):
    return {
        "id": template.pk, "name": template.name, "source": template.source.name,
        "stylesheet": template.stylesheet.name,
        "entry": template.entry,
        "library_key": template.library_key,
        "archived": template.library_key in LEGACY_LAYOUT_KEYS,
        "page_count": Page.objects.filter(template=template).count(),
        "fields": list(template.fields.values("id", "key", "label", "default")),
    }


def page_data(row):
    page = row["page"]
    return {
        "id": page.pk, "parent": page.parent_id, "template": page.template_id,
        "title": page.title, "slug": page.slug, "position": page.position,
        "published": page.published, "show_in_menu": page.show_in_menu, "meta_title": page.meta_title,
        "meta_description": page.meta_description, "values": page.values,
        "path": row["path"], "depth": row["depth"],
    }

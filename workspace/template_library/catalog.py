from django.conf import settings
from django.db import transaction

from ..models import Project, SiteTemplate
from .editor import NODE, normalize

LAYOUTS = {"home": "Главная", "section": "Раздел", "detail": "Внутренняя страница"}
# Идентификаторы Сайта компании сохраняются для уже назначенных макетов.
LAYOUT_KEYS = {role: f"studio-{role}" for role in LAYOUTS}
LEGACY_LAYOUT_KEYS = tuple(f"{family}-{role}" for family in ("catalog", "editorial") for role in LAYOUTS)
LABELS = {"heading": "Заголовок", "intro": "Вступление", "body": "Основной текст"}


@transaction.atomic
def seed_library():
    existing = SiteTemplate.objects.in_bulk(LAYOUT_KEYS.values(), field_name="library_key")
    added = 0
    for role, role_label in LAYOUTS.items():
        key = LAYOUT_KEYS[role]
        if key in existing:
            template = existing[key]
            if template.name == f"Сайт компании · {role_label}":
                template.name = role_label
                template.save(update_fields=["name"])
            continue
        filename = f"{role}.html"
        source = (settings.BASE_DIR / "templates" / "html" / filename).read_text(encoding="utf-8-sig")
        soup = normalize(source)
        for tag in soup.select("header .bar > strong, footer p"):
            tag["data-pf-site-name"] = ""
        for nav in soup.select('nav[aria-label="Главное меню"]'):
            nav["data-pf-site-list"] = "menu"
        if role in {"home", "section"}:
            for list_ in soup.select("main .cards"):
                list_["data-pf-site-list"] = "sections" if role == "home" else "children"
        fields = {}
        bindings = []
        for tag in soup.select("[data-seo-field]"):
            field = tag["data-seo-field"]
            fields.setdefault(field, tag.get_text())
            bindings.append({"node": tag[NODE], "field": field, "property": "text"})
        template = SiteTemplate.objects.create(
            library_key=key, name=role_label, entry=filename,
            working_html=str(soup), bindings=bindings,
        )
        for index, (key, default) in enumerate(fields.items()):
            template.fields.create(key=key, label=LABELS.get(key, key), default=default, position=index)
        added += 1
    return added


def site_stylesheet(project: Project) -> str:
    if project.site_css:
        with project.site_css.open("rb") as stylesheet:
            return stylesheet.read().decode("utf-8-sig")
    if project.theme in Project.Theme.values:
        return (settings.BASE_DIR / "templates" / "css" / f"{project.theme}.css").read_text(encoding="utf-8-sig")
    return ""

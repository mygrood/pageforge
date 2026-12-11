from dataclasses import dataclass

from django.db import transaction

from ..models import Page, SiteTemplate
from ..services import site_structure
from .catalog import LAYOUT_KEYS, seed_library


@dataclass(frozen=True)
class Starter:
    name: str
    intro: str
    theme: str
    sections: tuple


STARTERS = {
    "studio": Starter(
        "Сайт компании", "Направления работы, примеры проектов и материалы для клиентов.",
        "dark",
        (
            ("services", "Услуги", "Чем мы можем помочь.", ("consulting", "Консультация"), ("implementation", "Внедрение")),
            ("projects", "Проекты", "Примеры выполненных работ.", ("launch", "Запуск нового направления"), ("redesign", "Обновление сайта")),
            ("resources", "Материалы", "Рекомендации для подготовки к проекту.", ("brief", "Как составить бриф"), ("timeline", "Как спланировать сроки")),
        ),
    ),
    "catalog": Starter(
        "Тематический каталог", "Подборки, карточки и советы по выбору.",
        "warm",
        (
            ("collections", "Подборки", "Готовые списки для разных задач.", ("essential", "Базовая подборка"), ("compact", "Компактные варианты")),
            ("items", "Каталог", "Отдельные карточки с описаниями.", ("model-a", "Модель A"), ("model-b", "Модель B")),
            ("guides", "Советы", "Что стоит учесть перед выбором.", ("criteria", "Критерии выбора"), ("care", "Уход и обслуживание")),
        ),
    ),
    "editorial": Starter(
        "Информационный сайт", "Статьи, практические инструкции и ответы на частые вопросы.",
        "light",
        (
            ("articles", "Статьи", "Обзорные материалы по теме.", ("overview", "Обзор темы"), ("trends", "Тенденции и примеры")),
            ("tutorials", "Инструкции", "Пошаговые материалы для практики.", ("first-steps", "Первые шаги"), ("checklist", "Проверочный список")),
            ("questions", "Вопросы", "Ответы на частые вопросы читателей.", ("basics", "Основные понятия"), ("mistakes", "Частые ошибки")),
        ),
    ),
}


@transaction.atomic
def install_starter(project, key):
    seed_library()
    starter = STARTERS[key]
    layouts = SiteTemplate.objects.in_bulk(LAYOUT_KEYS.values(), field_name="library_key")
    home, section, detail = [layouts[LAYOUT_KEYS[role]] for role in ("home", "section", "detail")]
    if not project.theme and not project.site_css:
        project.theme = starter.theme
        project.save(update_fields=["theme"])

    def page(template, title, slug, intro, position=0, parent=None):
        return project.pages.create(
            template=template, title=title, slug=slug, parent=parent, position=position,
            meta_description=intro, values={"heading": title, "intro": intro},
        )

    project.homepage = page(home, project.name, "home", starter.intro)
    project.save(update_fields=["homepage"])
    for position, (slug, title, intro, *items) in enumerate(starter.sections, start=1):
        parent = page(section, title, slug, intro, position)
        for order, (item_slug, item_title) in enumerate(items):
            page(detail, item_title, item_slug, "", order, parent)
    return [home, section, detail]


def populate_site_lists(soup, project, page, site=None):
    for tag in soup.find_all(attrs={"data-pf-site-name": True}):
        tag.string = project.name
    lists = soup.find_all(attrs={"data-pf-site-list": True})
    if not lists:
        return
    home, rows = site if site is not None else site_structure(project)
    if not rows:
        return
    root = [row for row in rows if row["page"].parent_id is None]
    if home:
        root.sort(key=lambda row: row["page"].pk != home.pk)
    sections = [row for row in root if row["page"] != home]
    menu = [row for row in root if row["page"] == home or row["page"].show_in_menu]
    groups = {"menu": menu, "sections": sections, "children": [], "parent": []}
    if page is not None:
        groups["children"] = [row for row in rows if row["page"].parent_id == page.pk]
        groups["parent"] = [row for row in rows if row["page"].pk == page.parent_id]
    for container in lists:
        kind = container["data-pf-site-list"]
        if kind not in groups:
            continue
        container.clear()
        for row in groups[kind]:
            target: Page = row["page"]
            link = soup.new_tag("a", href=row["site_path"])
            link.string = "Главная" if kind == "menu" and target == home else target.title
            if page is not None and target.pk == page.pk:
                link["aria-current"] = "page"
            if kind in {"sections", "children"}:
                card = soup.new_tag("li")
                heading = soup.new_tag("h2")
                heading.append(link)
                card.append(heading)
                if target.meta_description:
                    description = soup.new_tag("p")
                    description.string = target.meta_description
                    card.append(description)
                container.append(card)
            else:
                container.append(link)

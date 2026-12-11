import json

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.db import transaction

from workspace.models import Project, SiteTemplate
from workspace.template_library.catalog import LAYOUT_KEYS, seed_library


DOMAIN = "aqualab.example"
REVISION = 1
LEGACY_TAIL = "Подбор зависит от условий конкретного дома. Начните с осмотра места установки."
LEGACY_INTROS = {
    "home": "АкваЛаб помогает подобрать систему фильтрации. Выберите оборудование, услугу или прочитайте материалы.",
    "oborudovanie": "Три задачи водоподготовки и решения для дома.",
    "uslugi": "От первого разговора до обслуживания системы.",
    "materialy": "Что полезно знать до выбора фильтра.",
}


def save_demo_page(project, template, slug, data, position, parent=None):
    title = data["title"]
    intro = data["intro"]
    values = {"heading": title, "intro": intro}
    if "body" in data:
        values["body"] = f'{intro}\n\n{data["body"]}'
    page, created = project.pages.get_or_create(parent=parent, slug=slug, defaults={
        "template": template, "title": title, "position": position, "published": True,
        "meta_title": f"{title} · АкваЛаб", "meta_description": intro, "values": values,
    })
    if not created:
        current_intro = page.values.get("intro", "")
        generated_body = page.values.get("body") == f"{current_intro}\n\n{LEGACY_TAIL}"
        if current_intro and (generated_body or current_intro == LEGACY_INTROS.get(slug)):
            page.values = {**page.values, "intro": intro}
            if generated_body and "body" in values:
                page.values["body"] = values["body"]
            changed = ["values"]
            if page.meta_description == current_intro:
                page.meta_description = intro
                changed.append("meta_description")
            page.save(update_fields=changed)
    return page


class Command(BaseCommand):
    help = "Добавляет или обновляет единственный демонстрационный сайт «АкваЛаб»."

    @transaction.atomic
    def handle(self, *args, **options):
        Project.objects.filter(
            name="Чистая вода", domain="water.example", description="Демонстрационный сайт о водоочистке.",
        ).delete()
        project = Project.objects.filter(domain=DOMAIN).order_by("pk").first()
        if project and project.demo_revision >= REVISION:
            return
        seed_library()
        if not project:
            project = Project.objects.create(
                name="АкваЛаб · демосайт", domain=DOMAIN, theme="warm",
                description="Пример сайта о водоподготовке с главной, разделами и внутренними страницами.",
            )
        data = json.loads((settings.BASE_DIR / "templates" / "demo" / "aqualab.json").read_text(encoding="utf-8"))
        templates = SiteTemplate.objects.in_bulk(LAYOUT_KEYS.values(), field_name="library_key")

        home = save_demo_page(project, templates[LAYOUT_KEYS["home"]], "home", data["home"], 0)
        for position, section in enumerate(data["sections"], start=1):
            parent = save_demo_page(project, templates[LAYOUT_KEYS["section"]], section["slug"], section, position)
            for order, detail in enumerate(section["pages"], start=1):
                save_demo_page(project, templates[LAYOUT_KEYS["detail"]], detail["slug"], detail, order, parent)

        if not project.homepage_id:
            project.homepage = home
        if not project.site_css:
            css = (settings.BASE_DIR / "templates" / "css" / "aqualab.css").read_bytes()
            project.site_css = ContentFile(css, name="aqualab.css")
        project.demo_revision = REVISION
        project.save(update_fields=["homepage", "site_css", "demo_revision"])
        self.stdout.write(self.style.SUCCESS("Демосайт «АкваЛаб» готов."))

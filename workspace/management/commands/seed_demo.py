from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.db import transaction

from workspace.models import Project


HTML = """<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><title>Водоочистка</title></head>
<body><main><p>Чистая вода · Инженерные решения</p>
<h1 data-seo-field="heading">Водоочистка</h1>
<p data-seo-field="intro"></p></main></body>
</html>"""
CSS = "body {margin: 0; padding: 4rem 2rem; background: #eaf2f2; color: #103438; font: 18px/1.5 system-ui} main {max-width: 680px; margin: auto} h1 {font-size: 2.5rem}"


class Command(BaseCommand):
    help = "Создаёт демонстрационный проект «Чистая вода»."

    @transaction.atomic
    def handle(self, *args, **options):
        if Project.objects.filter(name="Чистая вода", domain="water.example").exists():
            self.stdout.write("Демонстрационный проект уже существует.")
            return

        project = Project.objects.create(
            name="Чистая вода", domain="water.example", description="Демонстрационный сайт о водоочистке.",
        )
        template = project.templates.create(
            name="Информационная страница",
            source=ContentFile(HTML.encode(), name="article.html"),
            stylesheet=ContentFile(CSS.encode(), name="article.css"),
        )
        template.fields.create(key="heading", label="Заголовок H1", default="Системы водоочистки")
        template.fields.create(key="intro", label="Вступление")
        root = project.pages.create(
            template=template, title="Водоочистка", slug="water", published=True,
            values={"intro": "Подбираем оборудование по результатам анализа воды."},
        )
        for order, (slug, heading, intro) in enumerate([
            ("osmosis", "Обратный осмос", "Мембранная фильтрация для подготовки питьевой воды."),
            ("iron", "Обезжелезивание", "Подбираем систему по содержанию железа и расходу воды."),
        ], start=1):
            project.pages.create(
                parent=root, template=template, slug=slug, title=heading, position=order,
                values={"heading": heading, "intro": intro}, meta_description=intro,
            )
        self.stdout.write(self.style.SUCCESS("Создан проект «Чистая вода»."))

from io import BytesIO
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from bs4 import BeautifulSoup
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import Project, SiteTemplate
from .template_library.packages import encode_bundle


class WorkspaceFlowTests(TestCase):
    def setUp(self):
        directory = self.enterContext(TemporaryDirectory())
        self.enterContext(override_settings(MEDIA_ROOT=directory, STORAGES={
            "default": {"BACKEND": "django.core.files.storage.FileSystemStorage", "OPTIONS": {"location": directory}},
        }))
        self.api = APIClient()
        self.api.credentials(HTTP_X_PAGEFORGE_TOKEN=settings.API_TOKEN)

    def test_api_requires_session_and_loopback_host(self):
        self.assertEqual(APIClient().get("/api/projects/").status_code, 403)
        self.assertEqual(self.api.get("/api/projects/", HTTP_HOST="foreign.example").status_code, 400)
        self.assertEqual(self.api.get("/api/projects/").status_code, 200)

    def test_project_template_subpage_content_and_preview(self):
        project = self.api.post("/api/projects/", {"name": "Мой сайт"}, format="json")
        self.assertEqual(project.status_code, 201, project.data)
        base = f"/api/projects/{project.data['id']}/"
        updated = self.api.put(base, {"name": "Мой сайт", "domain": "example.com"}, format="json")
        self.assertEqual(updated.data["domain"], "example.com")

        template = self.api.post(f"{base}templates/", {
            "name": "Статья",
            "source": SimpleUploadedFile("article.html", b'<h1 data-seo-field="heading"></h1><script>bad()</script>'),
            "stylesheet": SimpleUploadedFile("article.css", b"h1 { color: green; }"),
        }, format="multipart")
        self.assertEqual(template.status_code, 201, template.data)
        template_id = template.data["id"]
        rename = self.api.put(f"{base}templates/{template_id}/", {"name": "Материал"}, format="multipart")
        self.assertEqual(rename.status_code, 200, rename.data)
        self.assertEqual(rename.data["source"], template.data["source"])

        fields = self.api.post(f"{base}templates/{template_id}/fields/", {
            "label": "Заголовок", "key": "heading", "default": "Значение по умолчанию",
        }, format="json")
        self.assertEqual(fields.status_code, 201, fields.data)
        field_id = fields.data["fields"][0]["id"]
        field_update = self.api.put(f"{base}templates/{template_id}/fields/{field_id}/", {
            "label": "Заголовок H1", "default": "Значение по умолчанию",
        }, format="json")
        self.assertEqual(field_update.data["fields"][0]["key"], "heading")

        parent_data = {"title": "Раздел", "slug": "section", "position": 0, "template": template_id}
        parent = self.api.post(f"{base}pages/", parent_data, format="json")
        self.assertEqual(parent.status_code, 201, parent.data)
        child_data = {**parent_data, "title": "Статья", "slug": "article", "parent": parent.data["id"]}
        child = self.api.post(f"{base}pages/", child_data, format="json")
        self.assertEqual(child.status_code, 201, child.data)
        self.assertEqual((child.data["path"], child.data["depth"]), ("/section/article", 1))
        invalid = self.api.put(f"{base}pages/{parent.data['id']}/", {**parent_data, "parent": child.data["id"]}, format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("parent", invalid.data)
        duplicate = self.api.post(f"{base}pages/", child_data, format="json")
        self.assertEqual(duplicate.status_code, 400)

        child_url = f"{base}pages/{child.data['id']}/"
        default = self.api.get(f"{child_url}preview/").data["html"]
        self.assertIn("Значение по умолчанию", default)
        content = self.api.put(f"{child_url}content/", {"heading": "<Проверка>"}, format="json")
        self.assertEqual(content.status_code, 200)
        self.assertEqual(self.api.get(child_url).data["values"], {"heading": "<Проверка>"})
        preview = self.api.get(f"{child_url}preview/").data["html"]
        self.assertIn("&lt;Проверка&gt;", preview)
        self.assertIn("color: green", preview)
        self.assertIn("Content-Security-Policy", preview)
        self.assertNotIn("<script", preview)

    def test_demo_is_repeatable(self):
        Project.objects.create(
            name="Чистая вода", domain="water.example", description="Демонстрационный сайт о водоочистке.",
        )
        personal = Project.objects.create(name="Рабочий сайт", domain="my-site.example")
        call_command("seed_demo_site")
        project = Project.objects.get(domain="aqualab.example")
        home = project.homepage
        home.values["heading"] = "Свой заголовок"
        home.save(update_fields=["values"])
        call_command("seed_demo_site")
        home.refresh_from_db()
        self.assertEqual(home.values["heading"], "Свой заголовок")
        self.assertEqual(project.pages.count(), 21)
        self.assertFalse(Project.objects.filter(domain="water.example").exists())
        self.assertTrue(Project.objects.filter(pk=personal.pk).exists())

    def test_site_preview_navigates_home_sections_and_child_pages(self):
        call_command("seed_demo_site")
        call_command("seed_demo_site")
        project = Project.objects.get(domain="aqualab.example")
        self.assertEqual(project.pages.count(), 21)
        path = f"/api/projects/{project.pk}/site-preview/"
        sitemap = self.api.get(path)
        self.assertEqual(sitemap.data["homepage"], project.homepage_id)
        self.assertEqual(sitemap.data["pages"][0]["path"], "/")
        section = project.pages.get(slug="oborudovanie")
        child = section.page_set.get(slug="osmos")
        hidden = project.pages.get(slug="materialy")
        hidden.show_in_menu = False
        hidden.save(update_fields=["show_in_menu"])
        home_doc = BeautifulSoup(self.api.get(f"{path}{project.homepage_id}/").data["html"], "html.parser")
        self.assertEqual(len(home_doc.select("nav a[data-pf-page]")), 4)
        self.assertEqual(len(home_doc.select(".cards a[data-pf-page]")), 4)
        self.assertIn("#1bdccc", home_doc.style.get_text())
        self.assertEqual(home_doc.select_one(f'.cards a[data-pf-page="{section.pk}"]').get_text(), "Оборудование")
        section_doc = BeautifulSoup(self.api.get(f"{path}{section.pk}/").data["html"], "html.parser")
        self.assertEqual(len(section_doc.select(".cards a[data-pf-page]")), 4)
        self.assertEqual(section_doc.select_one(f'.cards a[data-pf-page="{child.pk}"]').get_text(), "Питьевая вода")
        detail_doc = BeautifulSoup(self.api.get(f"{path}{child.pk}/").data["html"], "html.parser")
        self.assertIn("место для корпуса", detail_doc.article.get_text())

        other = Project.objects.create(name="Другой")
        other_page = other.pages.create(template=section.template, title="Другая страница", slug="other")
        self.assertEqual(self.api.get(f"{path}{other_page.pk}/").status_code, 404)
        self.assertEqual(self.api.put(path, {"homepage": other_page.pk}, format="json").status_code, 404)
        self.assertEqual(self.api.put(path, {"homepage": child.pk}, format="json").status_code, 404)
        updated = self.api.put(path, {"homepage": section.pk}, format="json")
        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(updated.data["homepage"], section.pk)
        self.assertEqual(next(page["path"] for page in updated.data["pages"] if page["id"] == section.pk), "/")
        self.assertEqual(self.api.get(path).data["homepage"], section.pk)

    def test_starters_create_editable_site_trees_and_list_batch_pages(self):
        shared_ids = None
        for starter in ("studio", "catalog", "editorial"):
            with self.subTest(starter=starter):
                project = Project.objects.create(name="Мой сайт")
                base = f"/api/projects/{project.pk}/"
                url = f"{base}templates/starters/"
                created = self.api.post(url, {"starter": starter}, format="json")
                self.assertEqual(created.status_code, 201, created.data)
                pages = created.data["pages"]
                templates = created.data["templates"]
                self.assertEqual(len(pages), 10)
                self.assertEqual(len(templates), 3)
                template_ids = [template["id"] for template in templates]
                if shared_ids is not None:
                    self.assertEqual(template_ids, shared_ids)
                shared_ids = template_ids
                home, section = pages[:2]
                self.assertEqual(home["slug"], "home")
                self.assertEqual(sum(page["depth"] == 0 for page in pages), 4)
                self.assertEqual(sum(page["parent"] == section["id"] for page in pages), 2)
                self.assertEqual(self.api.post(url, {"starter": starter}, format="json").status_code, 409)

                editor = self.api.get(f"{base}templates/{templates[2]['id']}/editor/")
                self.assertEqual({item["field"] for item in editor.data["bindings"]}, {"heading", "intro", "body"})
                batch = self.api.post(f"{base}templates/{templates[2]['id']}/batch/", {
                    "action": "create", "parent": section["id"], "mapping": {"title": "Запрос"},
                    "text": "\n".join(f"Новая страница {i}" for i in range(40)),
                }, format="json")
                self.assertEqual(batch.status_code, 201, batch.data)
                self.assertEqual(project.pages.count(), 50)
                preview = self.api.get(f"{base}pages/{section['id']}/preview/")
                soup = BeautifulSoup(preview.data["html"], "html.parser")
                self.assertEqual(len(soup.select("nav a")), 4)
                self.assertEqual(len(soup.select(".cards li")), 42)

    def test_deletes_respect_dependencies_and_remove_template_files(self):
        call_command("seed_demo_site")
        project = Project.objects.get(domain="aqualab.example")
        base = f"/api/projects/{project.pk}/"
        uploaded = self.api.post(f"{base}templates/", {
            "name": "Общий шаблон",
            "source": SimpleUploadedFile("layout.html", b"<h1>Page</h1>"),
            "stylesheet": SimpleUploadedFile("layout.css", b"h1 { color: blue }"),
        }, format="multipart")
        self.assertEqual(uploaded.status_code, 201, uploaded.data)
        template = SiteTemplate.objects.get(pk=uploaded.data["id"])
        project.pages.update(template=template)
        root = project.pages.get(slug="oborudovanie")
        template_url = f"{base}templates/{template.pk}/"
        self.assertEqual(self.api.delete(f"{base}pages/{root.pk}/").status_code, 409)
        self.assertEqual(self.api.delete(template_url).status_code, 409)
        self.assertTrue(template.source.storage.exists(template.source.name))
        self.assertEqual(self.api.delete(f"{base}pages/").status_code, 405)
        self.assertEqual(self.api.delete(f"{base}templates/").status_code, 405)

        other = Project.objects.create(name="Другой проект")
        child = root.page_set.first()
        self.assertEqual(self.api.delete(f"/api/projects/{other.pk}/pages/{child.pk}/").status_code, 404)
        self.assertEqual(self.api.delete(f"{base}pages/{child.pk}/").status_code, 204)
        self.assertEqual(self.api.get(f"{base}pages/{child.pk}/").status_code, 404)

        spare = self.api.post(f"{base}templates/", {
            "name": "Запасной",
            "source": SimpleUploadedFile("spare.html", b"<h1>Page</h1>"),
        }, format="multipart")
        self.assertEqual(spare.status_code, 201, spare.data)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.api.delete(f"{base}templates/{spare.data['id']}/").status_code, 204)
        self.assertFalse(template.source.storage.exists(spare.data["source"]))

        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.api.delete(base).status_code, 204)
        self.assertEqual(self.api.get(base).status_code, 404)
        self.assertFalse(project.pages.exists())
        self.assertTrue(SiteTemplate.objects.filter(pk=template.pk).exists())
        self.assertTrue(template.source.storage.exists(template.source.name))
        other_url = f"/api/projects/{other.pk}/templates/{template.pk}/"
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.api.delete(other_url).status_code, 204)
        self.assertFalse(template.source.storage.exists(template.source.name))
        self.assertFalse(template.stylesheet.storage.exists(template.stylesheet.name))
        self.assertTrue(Project.objects.filter(pk=other.pk).exists())

    def test_package_visual_bindings_and_batch_workflow(self):
        project = Project.objects.create(name="Пакет")
        base = f"/api/projects/{project.pk}/templates/"
        html = b'<html><head><link rel="stylesheet" href="../site.css"><title>Demo</title></head><body><h1>Demo</h1><img src="../img.png"><script>window.bad=true</script></body></html>'
        files = {
            "site/index.html": html, "other.html": b"<h1>Other</h1>",
            "img.png": b"png", "site.css": b".hero { background: url(img.png); } h1 {color: green}",
        }
        def upload(**data):
            return self.api.post(f"{base}import/", {
                **data, "archive": SimpleUploadedFile("site.zip", encode_bundle(files)),
            }, format="multipart")

        report = upload(entry="site/index.html")
        self.assertEqual(report.status_code, 200, report.data)
        self.assertEqual(report.data["assets"], ["img.png", "site.css"])
        self.assertEqual(report.data["missing"], [])
        created = upload(action="import", name="Лендинг", entry="site/index.html")
        self.assertEqual(created.status_code, 201, created.data)
        template = SiteTemplate.objects.get(pk=created.data["id"])
        path = f"{base}{template.pk}/editor/"
        editor = self.api.get(path).data
        soup = BeautifulSoup(editor["html"], "html.parser")
        node = soup.h1["data-pf-id"]
        metadata = soup.title["data-pf-id"]
        editor.update(fields=[{"key": "heading", "label": "Заголовок", "default": "По умолчанию"}], bindings=[
            {"node": node, "field": "heading", "property": "text"},
            {"node": metadata, "field": "heading", "property": "text"},
        ])
        invalid = {**editor, "bindings": [*editor["bindings"], editor["bindings"][0]]}
        self.assertEqual(self.api.put(path, invalid, format="json").status_code, 400)
        saved = self.api.put(path, editor, format="json")
        self.assertEqual(saved.status_code, 200, saved.data)
        editor["fields"].insert(0, {"key": "caption", "label": "Подпись", "default": ""})
        ordered = self.api.put(path, editor, format="json")
        self.assertEqual(ordered.status_code, 200, ordered.data)
        self.assertEqual([field["key"] for field in self.api.get(path).data["fields"]], ["caption", "heading"])
        preview = self.api.post(f"{path}preview/", editor, format="json")
        self.assertIn("data:image/png;base64,", preview.data["preview"])
        self.assertIn("color: green", preview.data["preview"])
        self.assertNotIn("window.bad", preview.data["preview"])
        self.assertEqual(preview.data["preview"].count("По умолчанию"), 2)

        batch_path = f"{base}{template.pk}/batch/"
        batch = {"source": "csv", "delimiter": ";", "mapping": {"title": "Имя", "value:heading": "Текст"}}
        duplicate = self.api.post(batch_path, {**batch, "action": "create", "text": "Имя;Текст\nФильтр;A\nФильтр;B"}, format="json")
        self.assertEqual(duplicate.status_code, 409)
        self.assertFalse(project.pages.exists())
        batch["text"] = 'Имя;Текст\nФильтр для дома;"Дом; фильтр"\nФильтр для дачи;Дача'
        dry_run = self.api.post(batch_path, {**batch, "action": "preview"}, format="json")
        self.assertEqual(dry_run.data["rows"][0]["path"], "/filtr-dlya-doma/")
        made = self.api.post(batch_path, {**batch, "action": "create"}, format="json")
        self.assertEqual(made.status_code, 201, made.data)
        page = project.pages.get(pk=made.data["ids"][0])
        self.assertFalse(page.published)
        self.assertEqual(page.values["heading"], "Дом; фильтр")
        rendered = self.api.get(f"/api/projects/{project.pk}/pages/{page.pk}/preview/").data["html"]
        self.assertEqual(rendered.count("Дом; фильтр"), 2)
        self.assertEqual(self.api.patch(batch_path, {
            "ids": made.data["ids"], "action": "fill", "field": "heading", "value": "Обновлено",
        }, format="json").status_code, 204)
        self.assertEqual(self.api.patch(batch_path, {
            "ids": made.data["ids"], "action": "publish",
        }, format="json").status_code, 204)
        page.refresh_from_db()
        self.assertTrue(page.published)
        self.assertEqual(page.values["heading"], "Обновлено")

        soup.h1.decompose()
        editor["html"] = str(soup)
        self.assertEqual(self.api.put(path, editor, format="json").status_code, 200)
        self.assertEqual(len(self.api.get(path).data["bindings"]), 2)
        page.refresh_from_db()
        self.assertEqual(page.values["heading"], "Обновлено")

    def test_folder_reports_missing_files_and_zip_rejects_parent_paths(self):
        project = Project.objects.create(name="Импорт")
        url = f"/api/projects/{project.pk}/templates/import/"
        folder = self.api.post(url, {
            "paths": ["index.html", "style.css"],
            "files": [SimpleUploadedFile("index.html", b'<img src="missing.png">'), SimpleUploadedFile("style.css", b"body {}")],
        }, format="multipart")
        self.assertEqual(folder.status_code, 200, folder.data)
        self.assertEqual(folder.data["missing"], ["missing.png"])
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("../index.html", "<h1>Unsafe path</h1>")
        invalid = self.api.post(url, {"archive": SimpleUploadedFile("site.zip", buffer.getvalue())}, format="multipart")
        self.assertEqual(invalid.status_code, 400)
        self.assertFalse(SiteTemplate.objects.exists())

    def test_library_templates_are_shared_and_css_is_applied_per_project(self):
        call_command("seed_library")
        call_command("seed_library")
        self.assertEqual(SiteTemplate.objects.exclude(library_key=None).count(), 3)
        first = Project.objects.create(name="Первый сайт", theme="dark")
        second = Project.objects.create(name="Второй сайт", theme="warm")
        a, b = [f"/api/projects/{project.pk}/" for project in (first, second)]
        template = SiteTemplate.objects.get(library_key="studio-home")
        for base in (a, b):
            ids = {row["id"] for row in self.api.get(f"{base}templates/").data}
            self.assertIn(template.pk, ids)
            created = self.api.post(f"{base}pages/", {
                "title": "Главная", "slug": "home", "position": 0, "template": template.pk,
            }, format="json")
            self.assertEqual(created.status_code, 201, created.data)
        page_a, page_b = first.pages.get(), second.pages.get()
        html_a = self.api.get(f"{a}pages/{page_a.pk}/preview/").data["html"]
        html_b = self.api.get(f"{b}pages/{page_b.pk}/preview/").data["html"]
        self.assertIn("color-scheme:dark", html_a)
        self.assertIn("color-scheme:light", html_b)
        self.assertIn(first.name, html_a)
        self.assertNotIn(second.name, html_a)
        self.assertIn(second.name, html_b)
        upload = self.api.put(f"{a}style/", {
            "stylesheet": SimpleUploadedFile("custom.css", b"body { background: tomato; }"),
        }, format="multipart")
        self.assertEqual(upload.status_code, 200, upload.data)
        html_a = self.api.get(f"{a}pages/{page_a.pk}/preview/").data["html"]
        self.assertIn("background: tomato", html_a)
        self.assertNotIn("color-scheme:dark", html_a)
        self.assertNotIn("background: tomato", self.api.get(f"{b}pages/{page_b.pk}/preview/").data["html"])
        with self.captureOnCommitCallbacks(execute=True):
            changed = self.api.put(f"{a}style/", {"theme": "warm", "clear": "true"}, format="multipart")
        self.assertEqual(changed.status_code, 200, changed.data)
        self.assertEqual((changed.data["theme"], changed.data["site_css"]), ("warm", ""))
        self.assertFalse(first.site_css.storage.exists(upload.data["site_css"]))
        self.assertIn("--bg:#f5f2e9", self.api.get(f"{a}pages/{page_a.pk}/preview/").data["html"])
        self.assertEqual(self.api.put(a, {"name": first.name}, format="json").data["theme"], "warm")
        self.assertEqual(self.api.delete(f"{a}templates/{template.pk}/").status_code, 409)
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.api.delete(a).status_code, 204)
        self.assertTrue(SiteTemplate.objects.filter(pk=template.pk).exists())
        self.assertEqual(self.api.get(f"{b}pages/{page_b.pk}/preview/").status_code, 200)

    def test_existing_pages_keep_retired_templates_and_content(self):
        project = Project.objects.create(name="Старый сайт")
        other = Project.objects.create(name="Новый сайт")
        template = SiteTemplate.objects.create(
            name="Мой каталог", library_key="catalog-detail",
            working_html='<h1 data-pf-id="heading">Каталог</h1>',
            bindings=[{"node": "heading", "field": "heading", "property": "text"}],
        )
        template.fields.create(key="heading", label="Мой заголовок")
        page = project.pages.create(template=template, title="Старая карточка", slug="card",
                                    values={"heading": "Мой текст"})
        call_command("seed_library")
        base = f"/api/projects/{project.pk}/"
        other_base = f"/api/projects/{other.pk}/"
        rows = self.api.get(f"{base}templates/").data
        self.assertEqual(len(rows), 4)
        self.assertTrue(next(row for row in rows if row["id"] == template.pk)["archived"])
        self.assertEqual(len(self.api.get(f"{other_base}templates/").data), 3)
        payload = {"template": template.pk, "title": "Карточка", "slug": "card", "position": 0}
        self.assertEqual(self.api.put(f"{base}pages/{page.pk}/", payload, format="json").status_code, 200)
        self.assertEqual(self.api.post(f"{other_base}pages/", payload, format="json").status_code, 400)
        self.assertEqual(self.api.post(f"{base}templates/{template.pk}/batch/", {}, format="json").status_code, 400)
        preview = self.api.get(f"{base}pages/{page.pk}/preview/")
        self.assertIn("Мой текст", preview.data["html"])
        template.refresh_from_db()
        self.assertEqual(template.name, "Мой каталог")

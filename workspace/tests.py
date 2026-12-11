from tempfile import TemporaryDirectory

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import Project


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
        call_command("seed_demo")
        call_command("seed_demo")
        project = Project.objects.get(domain="water.example")
        self.assertEqual(project.pages.count(), 3)

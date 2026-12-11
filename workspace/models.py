from django.core.validators import RegexValidator
from django.db import models


def source_path(instance, filename):
    return f"projects/{instance.project_id}/templates/{filename}"


class Project(models.Model):
    name = models.CharField("Название", max_length=150)
    domain = models.CharField("Домен", max_length=255, blank=True)
    description = models.TextField("Описание", blank=True)

    def __str__(self):
        return self.name


class SiteTemplate(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="templates")
    name = models.CharField("Название шаблона", max_length=150)
    source = models.FileField("HTML-файл", upload_to=source_path)
    stylesheet = models.FileField("CSS-файл", upload_to=source_path, blank=True)

    def __str__(self):
        return self.name


class EditableField(models.Model):
    template = models.ForeignKey(SiteTemplate, on_delete=models.CASCADE, related_name="fields")
    key = models.CharField("Ключ", max_length=64, validators=[RegexValidator(r"\A[a-z][a-z0-9_-]*\Z", "Используйте строчные латинские буквы, цифры, дефис или подчёркивание. Ключ должен начинаться с буквы.")])
    label = models.CharField("Подпись", max_length=150)
    default = models.TextField("Значение по умолчанию", blank=True)

    class Meta:
        ordering = ["pk"]
        unique_together = [("template", "key")]


class Page(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="pages")
    parent = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, verbose_name="Родитель")
    template = models.ForeignKey(SiteTemplate, on_delete=models.PROTECT, verbose_name="Шаблон")
    title = models.CharField("Заголовок", max_length=200)
    slug = models.SlugField("Адресный сегмент", max_length=120, allow_unicode=True)
    position = models.PositiveIntegerField("Порядок", default=0)
    published = models.BooleanField("Опубликована", default=False)
    meta_title = models.CharField("Meta title", max_length=200, blank=True)
    meta_description = models.TextField("Meta description", blank=True)
    values = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["position", "pk"]
        constraints = [
            models.UniqueConstraint(fields=["project", "slug"], condition=models.Q(parent__isnull=True), name="root_page_slug"),
            models.UniqueConstraint(fields=["parent", "slug"], name="child_page_slug"),
        ]

    def __str__(self):
        return self.title

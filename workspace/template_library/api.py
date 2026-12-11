import csv
import io
from collections import Counter

from django.core.files.base import ContentFile
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from ..models import Page, Project, SiteTemplate
from ..serialization import page_data, project_data, template_data
from ..services import resource_tree
from .catalog import LEGACY_LAYOUT_KEYS
from .editor import editor_data, editor_preview, load_document, save_editor
from .packages import encode_bundle, input_files, inspect_bundle
from .starters import STARTERS, install_starter


CYRILLIC = str.maketrans({letter: "" if latin == "-" else latin for letter, latin in zip(
    "абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
    "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch - y - e yu ya".split(),
    strict=True,
)})


@api_view(["GET", "POST"])
def starters(request, project_id):
    if request.method == "GET":
        get_object_or_404(Project, pk=project_id)
        return Response([{"id": key, "name": starter.name} for key, starter in STARTERS.items()])
    key = request.data.get("starter")
    if not isinstance(key, str) or key not in STARTERS:
        raise ValidationError("Выберите готовый набор.")
    with transaction.atomic():
        project = get_object_or_404(Project.objects.select_for_update(), pk=project_id)
        if project.pages.exists():
            return Response({"detail": "Готовый набор можно добавить в проект без страниц."}, status=409)
        templates = install_starter(project, key)
        return Response({
            "project": project_data(project),
            "templates": [template_data(template) for template in templates],
            "pages": [page_data(row) for row in resource_tree(project)],
        }, status=201)


@api_view(["POST"])
def import_template(request, project_id):
    get_object_or_404(Project, pk=project_id)
    files = input_files(request)
    report = inspect_bundle(files, request.data.get("entry"))
    if request.data.get("action") != "import":
        return Response(report)
    name = request.data.get("name", "").strip()
    if not name or len(name) > 150:
        raise ValidationError("Укажите название шаблона длиной до 150 символов.")
    entry = report["entry"]
    template = SiteTemplate.objects.create(
        name=name, entry=entry,
        source=ContentFile(files[entry], name="entry.html"),
        bundle=ContentFile(encode_bundle(files), name="layout.zip"),
    )
    return Response(template_data(template), status=201)


def document_response(template):
    html, bindings = load_document(template)
    return {**template_data(template), "html": html, "bindings": bindings}


def optional_id(value):
    if value in (None, ""):
        return None
    if type(value) is int and 0 < value <= 2**63 - 1:
        return value
    if isinstance(value, str) and value.isascii() and value.isdecimal() and 0 < len(value) <= 18:
        return int(value)
    raise ValidationError("Неверный идентификатор страницы.")


@api_view(["GET", "PUT"])
def edit_template(request, project_id, pk):
    get_object_or_404(Project, pk=project_id)
    if request.method == "PUT":
        with transaction.atomic():
            template = get_object_or_404(SiteTemplate, pk=pk)
            html, fields, bindings = editor_data(request.data, template)
            save_editor(template, html, fields, bindings, request.data.get("name"))
            return Response(document_response(template))
    template = get_object_or_404(SiteTemplate, pk=pk)
    return Response(document_response(template))


@api_view(["POST"])
def preview_template(request, project_id, pk):
    project = get_object_or_404(Project, pk=project_id)
    template = get_object_or_404(SiteTemplate, pk=pk)
    html, fields, bindings = editor_data(request.data, template)
    page_id = optional_id(request.data.get("page"))
    page = get_object_or_404(Page, template=template, project_id=project_id, pk=page_id) if page_id else None
    return Response({"html": html, "preview": editor_preview(template, html, bindings, fields, project, page)})


def csv_rows(text, delimiter):
    try:
        reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")), delimiter=delimiter, strict=True)
        columns = reader.fieldnames or []
        if not columns or len(columns) > 100 or any(not name.strip() for name in columns) or len(columns) != len(set(columns)):
            raise ValidationError("Первая строка CSV должна содержать уникальные имена колонок.")
        rows = []
        for row in reader:
            if None in row or None in row.values():
                raise ValidationError(f"В строке CSV {reader.line_num} неверное число колонок.")
            if any(value.strip() for value in row.values()):
                rows.append(row)
            if len(rows) > 500:
                raise ValidationError("Пачка должна содержать до 500 страниц.")
        return columns, rows
    except csv.Error as exc:
        raise ValidationError("Проверьте разделитель и кавычки CSV.") from exc


def batch_rows(data, project, template, parent):
    text = data.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > 2_000_000:
        raise ValidationError("Вставьте список или загрузите CSV размером до 2 МБ.")
    if data.get("source") == "csv":
        delimiter = data.get("delimiter")
        if delimiter not in {",", ";", "\t"}:
            raise ValidationError("Выберите разделитель CSV.")
        columns, inputs = csv_rows(text, delimiter)
    else:
        columns = ["Запрос"]
        inputs = [{"Запрос": line.strip()} for line in text.splitlines() if line.strip()]
    if data.get("action") == "columns":
        return {"columns": columns}
    if not inputs or len(inputs) > 500:
        raise ValidationError("Пачка должна содержать от 1 до 500 страниц.")
    mapping = data.get("mapping")
    if not isinstance(mapping, dict) or not mapping.get("title"):
        raise ValidationError("Сопоставьте колонку с названием страницы.")
    field_keys = set(template.fields.values_list("key", flat=True))
    allowed = {"title", "slug", "meta_title", "meta_description"} | {f"value:{key}" for key in field_keys}
    if any(key not in allowed or column not in columns for key, column in mapping.items()):
        raise ValidationError("Проверьте сопоставление колонок.")
    existing = set(project.pages.filter(parent=parent).values_list("slug", flat=True))
    prefix = next((row["path"] for row in resource_tree(project) if row["page"].pk == parent.pk), "") if parent else ""
    rows = []
    for source in inputs:
        mapped = {key: source[column].strip() for key, column in mapping.items()}
        title = mapped["title"]
        raw_slug = mapped.get("slug") or title
        slug = slugify(raw_slug.lower().translate(CYRILLIC), allow_unicode=True)[:120].rstrip("-")
        errors = []
        if not title or len(title) > 200:
            errors.append("Название должно содержать от 1 до 200 символов.")
        if not slug:
            errors.append("Не удалось сформировать адрес.")
        elif slug in existing:
            errors.append("Адрес уже используется.")
        if len(mapped.get("meta_title", "")) > 200:
            errors.append("Meta title длиннее 200 символов.")
        rows.append({
            "title": title, "slug": slug, "path": f"{prefix}/{slug}/", "errors": errors,
            "meta_title": mapped.get("meta_title", ""), "meta_description": mapped.get("meta_description", ""),
            "values": {key[6:]: val for key, val in mapped.items() if key.startswith("value:")},
        })
    occurrences = Counter(row["slug"] for row in rows)
    for row in rows:
        if row["slug"] and occurrences[row["slug"]] > 1:
            row["errors"].append("Адрес повторяется в пачке.")
    return {"columns": columns, "rows": rows}


@api_view(["POST", "PATCH"])
@transaction.atomic
def batch(request, project_id, pk):
    project = get_object_or_404(Project, pk=project_id)
    template = get_object_or_404(SiteTemplate, pk=pk)
    if request.method == "PATCH":
        ids = request.data.get("ids")
        if (not isinstance(ids, list) or not 1 <= len(ids) <= 500
                or any(type(pk) is not int or pk <= 0 for pk in ids)):
            raise ValidationError("Проверьте список страниц пачки.")
        pages = Page.objects.filter(project_id=project_id, template=template, pk__in=ids)
        if pages.count() != len(set(ids)):
            raise ValidationError("Часть страниц пачки отсутствует или использует другой шаблон.")
        if request.data.get("action") == "publish":
            pages.update(published=True)
        elif request.data.get("action") == "fill":
            key = request.data.get("field")
            value = request.data.get("value")
            if not isinstance(key, str) or not template.fields.filter(key=key).exists() or not isinstance(value, str) or len(value) > 100_000:
                raise ValidationError("Проверьте поле шаблона и значение.")
            changed = list(pages)
            for page in changed:
                page.values = {**page.values, key: value}
            Page.objects.bulk_update(changed, ["values"])
        else:
            raise ValidationError("Выберите действие для пачки.")
        return Response(status=204)
    if template.library_key in LEGACY_LAYOUT_KEYS:
        raise ValidationError("Для новых страниц выберите один из базовых или импортированных шаблонов.")
    parent_id = optional_id(request.data.get("parent"))
    parent = get_object_or_404(Page, project_id=project_id, pk=parent_id) if parent_id else None
    result = batch_rows(request.data, project, template, parent)
    if request.data.get("action") != "create":
        return Response(result)
    if any(row["errors"] for row in result["rows"]):
        return Response({"detail": "Исправьте ошибки адресов и названий перед созданием."}, status=409)
    pages = Page.objects.bulk_create([
        Page(project=project, parent=parent, template=template, title=row["title"], slug=row["slug"],
             meta_title=row["meta_title"], meta_description=row["meta_description"], values=row["values"])
        for row in result["rows"]
    ])
    return Response({"ids": [page.pk for page in pages]}, status=201)

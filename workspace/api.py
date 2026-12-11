import mimetypes

from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import FileResponse, Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_safe
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .forms import ContentForm, FieldForm, PageForm, ProjectForm, TemplateForm
from .models import EditableField, Page, Project, SiteTemplate
from .services import render_preview, resource_tree


def save_form(form):
    try:
        with transaction.atomic():
            if not form.is_valid():
                raise ValidationError(form.errors)
            return form.save()
    except IntegrityError as exc:
        raise ValidationError({"__all__": ["Такая запись уже существует. Обновите данные."]}) from exc


def project_data(project):
    return {"id": project.pk, "name": project.name, "domain": project.domain, "description": project.description}


def template_data(template):
    return {
        "id": template.pk, "name": template.name, "source": template.source.name,
        "stylesheet": template.stylesheet.name,
        "fields": list(template.fields.values("id", "key", "label", "default")),
    }


def page_data(row):
    page = row["page"]
    return {
        "id": page.pk, "parent": page.parent_id, "template": page.template_id,
        "title": page.title, "slug": page.slug, "position": page.position,
        "published": page.published, "meta_title": page.meta_title,
        "meta_description": page.meta_description, "values": page.values,
        "path": row["path"], "depth": row["depth"],
    }


@require_safe
def health(request):
    return HttpResponse("ok", content_type="text/plain", headers={"Cache-Control": "no-store"})


@require_safe
def shell(request):
    index = settings.BASE_DIR / "frontend" / "dist" / "index.html"
    if not index.is_file():
        return HttpResponse("Сначала соберите интерфейс командой npm run build.", status=503)
    html = index.read_text(encoding="utf-8").replace("__PAGEFORGE_TOKEN__", settings.API_TOKEN)
    return HttpResponse(html, headers={
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; frame-ancestors 'none'; object-src 'none'",
        "Cross-Origin-Resource-Policy": "same-origin",
    })


@require_safe
def frontend_asset(request, name):
    root = (settings.BASE_DIR / "frontend" / "dist" / "assets").resolve()
    asset = (root / name).resolve()
    if not asset.is_relative_to(root) or not asset.is_file():
        raise Http404
    content_type = mimetypes.guess_type(asset.name)[0] or "application/octet-stream"
    return FileResponse(asset.open("rb"), content_type=content_type,
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})


@api_view(["GET", "POST"])
def projects(request):
    if request.method == "POST":
        return Response(project_data(save_form(ProjectForm(request.data))), status=201)
    return Response([project_data(project) for project in Project.objects.order_by("name", "pk")])


@api_view(["GET", "PUT"])
def project_detail(request, project_id):
    project = get_object_or_404(Project, pk=project_id)
    if request.method == "PUT":
        project = save_form(ProjectForm(request.data, instance=project))
    return Response(project_data(project))


@api_view(["GET", "POST", "PUT"])
def pages(request, project_id, pk=None):
    project = get_object_or_404(Project, pk=project_id)
    page = get_object_or_404(project.pages, pk=pk) if pk else Page(project=project)
    if request.method == "GET":
        rows = [page_data(row) for row in resource_tree(project)]
        return Response(next(row for row in rows if row["id"] == pk) if pk else rows)
    if (request.method == "PUT") != bool(pk):
        return Response(status=405)
    page = save_form(PageForm(request.data, instance=page))
    row = next(row for row in resource_tree(project) if row["page"].pk == page.pk)
    return Response(page_data(row), status=200 if pk else 201)


@api_view(["GET", "POST", "PUT"])
def templates(request, project_id, pk=None):
    project = get_object_or_404(Project, pk=project_id)
    template = get_object_or_404(project.templates, pk=pk) if pk else SiteTemplate(project=project)
    if request.method == "GET":
        if pk:
            return Response(template_data(template))
        return Response([template_data(item) for item in project.templates.order_by("name", "pk")])
    if (request.method == "PUT") != bool(pk):
        return Response(status=405)
    template = save_form(TemplateForm(request.data, request.FILES, instance=template))
    return Response(template_data(template), status=200 if pk else 201)


@api_view(["POST", "PUT"])
def fields(request, project_id, pk, field_id=None):
    template = get_object_or_404(SiteTemplate, pk=pk, project_id=project_id)
    if (request.method == "PUT") != bool(field_id):
        return Response(status=405)
    field = get_object_or_404(template.fields, pk=field_id) if field_id else EditableField(template=template)
    form = FieldForm(request.data, instance=field)
    form.fields["key"].disabled = bool(field_id)
    save_form(form)
    return Response(template_data(template), status=200 if field_id else 201)


@api_view(["PUT"])
@transaction.atomic
def content(request, project_id, pk):
    page = get_object_or_404(Page.objects.select_related("template"), pk=pk, project_id=project_id)
    form = ContentForm(request.data, page=page)
    if not form.is_valid():
        raise ValidationError(form.errors)
    page.values = {**page.values, **form.cleaned_data}
    page.save(update_fields=["values"])
    return Response(page.values)


@api_view(["GET"])
def preview(request, project_id, pk):
    page = get_object_or_404(Page.objects.select_related("template"), pk=pk, project_id=project_id)
    try:
        return Response({"html": render_preview(page)})
    except FileNotFoundError as exc:
        raise Http404("Файл шаблона отсутствует в хранилище.") from exc

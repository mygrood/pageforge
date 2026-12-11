from django.db import IntegrityError, transaction
from django.db.models import Q, RestrictedError
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .forms import ContentForm, FieldForm, PageForm, ProjectForm, ProjectStyleForm, TemplateForm
from .models import EditableField, Page, Project, SiteTemplate
from .serialization import page_data, project_data, template_data
from .services import delete_files_after_commit, delete_template_files_after_commit, resource_tree
from .template_library.catalog import LEGACY_LAYOUT_KEYS


def save_form(form):
    try:
        with transaction.atomic():
            instance = form.instance
            if instance.pk and not type(instance)._default_manager.filter(pk=instance.pk).exists():
                raise Http404("Запись была удалена.")
            if not form.is_valid():
                raise ValidationError(form.errors)
            return form.save()
    except IntegrityError as exc:
        raise ValidationError({"__all__": ["Такая запись уже существует. Обновите данные."]}) from exc


@api_view(["GET", "POST"])
def projects(request):
    if request.method == "POST":
        return Response(project_data(save_form(ProjectForm(request.data))), status=201)
    return Response([project_data(project) for project in Project.objects.order_by("name", "pk")])


@api_view(["GET", "PUT", "DELETE"])
def project_detail(request, project_id):
    if request.method == "DELETE":
        try:
            with transaction.atomic():
                project = get_object_or_404(Project, pk=project_id)
                css = project.site_css
                project.delete()
                delete_files_after_commit([css])
        except RestrictedError:
            return Response({"detail": "Проект связан со страницами другого проекта."}, status=409)
        return Response(status=204)
    project = get_object_or_404(Project, pk=project_id)
    if request.method == "PUT":
        data = request.data.copy()
        data.setdefault("theme", project.theme)
        project = save_form(ProjectForm(data, instance=project))
    return Response(project_data(project))


@api_view(["PUT"])
@transaction.atomic
def project_style(request, project_id):
    project = get_object_or_404(Project, pk=project_id)
    form = ProjectStyleForm(request.data, request.FILES)
    if not form.is_valid():
        raise ValidationError(form.errors)
    upload = form.cleaned_data["stylesheet"]
    changed = []
    if "theme" in request.data:
        project.theme = form.cleaned_data["theme"]
        changed.append("theme")
    if upload or form.cleaned_data["clear"]:
        old = project.site_css
        project.site_css = upload or ""
        changed.append("site_css")
        delete_files_after_commit([old])
    if changed:
        project.save(update_fields=changed)
    return Response(project_data(project))


@api_view(["GET", "POST", "PUT", "DELETE"])
def pages(request, project_id, pk=None):
    if request.method == "DELETE":
        if pk is None:
            return Response(status=405)
        try:
            with transaction.atomic():
                page = get_object_or_404(Page, project_id=project_id, pk=pk)
                page.delete()
        except RestrictedError:
            return Response({"detail": "У страницы есть подстраницы. Перенесите или удалите их сначала."}, status=409)
        return Response(status=204)
    project = get_object_or_404(Project, pk=project_id)
    page = get_object_or_404(project.pages, pk=pk) if pk else Page(project=project)
    if request.method == "GET":
        rows = [page_data(row) for row in resource_tree(project)]
        return Response(next(row for row in rows if row["id"] == pk) if pk else rows)
    if (request.method == "PUT") != bool(pk):
        return Response(status=405)
    data = request.data.copy()
    data.setdefault("show_in_menu", page.show_in_menu)
    page = save_form(PageForm(data, instance=page))
    row = next(row for row in resource_tree(project) if row["page"].pk == page.pk)
    return Response(page_data(row), status=200 if pk else 201)


@api_view(["GET", "POST", "PUT", "DELETE"])
def templates(request, project_id, pk=None):
    get_object_or_404(Project, pk=project_id)
    if request.method == "DELETE":
        if pk is None:
            return Response(status=405)
        try:
            with transaction.atomic():
                template = get_object_or_404(SiteTemplate, pk=pk)
                if template.library_key:
                    return Response({"detail": "Этот шаблон входит в комплект PAGEFORGE."}, status=409)
                template.delete()
                delete_template_files_after_commit([template])
        except RestrictedError:
            return Response({"detail": "Шаблон используется страницами. Назначьте им другой шаблон во всех проектах."}, status=409)
        return Response(status=204)
    template = get_object_or_404(SiteTemplate, pk=pk) if pk else SiteTemplate()
    if request.method == "GET":
        if pk:
            return Response(template_data(template))
        items = SiteTemplate.objects.filter(
            ~Q(library_key__in=LEGACY_LAYOUT_KEYS) | Q(page__project_id=project_id),
        ).distinct().order_by("name", "pk")
        return Response([template_data(item) for item in items])
    if (request.method == "PUT") != bool(pk):
        return Response(status=405)
    template = save_form(TemplateForm(request.data, request.FILES, instance=template))
    return Response(template_data(template), status=200 if pk else 201)


@api_view(["POST", "PUT"])
def fields(request, project_id, pk, field_id=None):
    get_object_or_404(Project, pk=project_id)
    template = get_object_or_404(SiteTemplate, pk=pk)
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

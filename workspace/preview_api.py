from django.db import transaction
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .models import Page, Project
from .services import render_preview, site_structure


@api_view(["GET", "PUT"])
def site_preview(request, project_id, pk=None):
    if request.method == "PUT":
        if pk is not None:
            return Response(status=405)
        with transaction.atomic():
            project = get_object_or_404(Project, pk=project_id)
            page_id = request.data.get("homepage")
            if type(page_id) is not int or not 1 <= page_id <= 2**63 - 1:
                raise ValidationError("Выберите страницу верхнего уровня.")
            home = get_object_or_404(project.pages, pk=page_id, parent__isnull=True)
            project.homepage = home
            project.save(update_fields=["homepage"])
    else:
        project = get_object_or_404(Project, pk=project_id)
    site = site_structure(project)
    home, rows = site
    if pk is None:
        return Response({
            "homepage": home.pk if home else None,
            "pages": [{
                "id": row["page"].pk, "title": row["page"].title, "parent": row["page"].parent_id,
                "path": row["site_path"], "depth": row["depth"], "published": row["page"].published,
                "show_in_menu": row["page"].parent_id is None and (row["page"] == home or row["page"].show_in_menu),
            } for row in rows],
        })
    page = get_object_or_404(project.pages.select_related("project", "template"), pk=pk)
    try:
        return Response({"html": render_preview(page, site=site)})
    except FileNotFoundError as exc:
        raise Http404("Файл шаблона отсутствует в хранилище.") from exc


@api_view(["GET"])
def preview(request, project_id, pk):
    page = get_object_or_404(Page.objects.select_related("template"), pk=pk, project_id=project_id)
    try:
        return Response({"html": render_preview(page)})
    except FileNotFoundError as exc:
        raise Http404("Файл шаблона отсутствует в хранилище.") from exc

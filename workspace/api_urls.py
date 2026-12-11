from django.urls import path

from . import api, frontend, preview_api
from .template_library import api as template_api

urlpatterns = [
    path("", frontend.shell),
    path("assets/<path:name>", frontend.frontend_asset),
    path("api/health/", frontend.health),
    path("api/projects/", api.projects),
    path("api/projects/<int:project_id>/", api.project_detail),
    path("api/projects/<int:project_id>/style/", api.project_style),
    path("api/projects/<int:project_id>/site-preview/", preview_api.site_preview),
    path("api/projects/<int:project_id>/site-preview/<int:pk>/", preview_api.site_preview),
    path("api/projects/<int:project_id>/pages/", api.pages),
    path("api/projects/<int:project_id>/pages/<int:pk>/", api.pages),
    path("api/projects/<int:project_id>/templates/", api.templates),
    path("api/projects/<int:project_id>/templates/import/", template_api.import_template),
    path("api/projects/<int:project_id>/templates/starters/", template_api.starters),
    path("api/projects/<int:project_id>/templates/<int:pk>/", api.templates),
    path("api/projects/<int:project_id>/templates/<int:pk>/editor/", template_api.edit_template),
    path("api/projects/<int:project_id>/templates/<int:pk>/editor/preview/", template_api.preview_template),
    path("api/projects/<int:project_id>/templates/<int:pk>/batch/", template_api.batch),
    path("api/projects/<int:project_id>/templates/<int:pk>/fields/", api.fields),
    path("api/projects/<int:project_id>/templates/<int:pk>/fields/<int:field_id>/", api.fields),
    path("api/projects/<int:project_id>/pages/<int:pk>/content/", api.content),
    path("api/projects/<int:project_id>/pages/<int:pk>/preview/", preview_api.preview),
]

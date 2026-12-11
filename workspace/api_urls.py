from django.urls import path

from . import api

urlpatterns = [
    path("", api.shell),
    path("assets/<path:name>", api.frontend_asset),
    path("api/health/", api.health),
    path("api/projects/", api.projects),
    path("api/projects/<int:project_id>/", api.project_detail),
    path("api/projects/<int:project_id>/pages/", api.pages),
    path("api/projects/<int:project_id>/pages/<int:pk>/", api.pages),
    path("api/projects/<int:project_id>/templates/", api.templates),
    path("api/projects/<int:project_id>/templates/<int:pk>/", api.templates),
    path("api/projects/<int:project_id>/templates/<int:pk>/fields/", api.fields),
    path("api/projects/<int:project_id>/templates/<int:pk>/fields/<int:field_id>/", api.fields),
    path("api/projects/<int:project_id>/pages/<int:pk>/content/", api.content),
    path("api/projects/<int:project_id>/pages/<int:pk>/preview/", api.preview),
]

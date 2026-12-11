from secrets import compare_digest

from django.conf import settings
from rest_framework.permissions import BasePermission


class LocalSession(BasePermission):
    message = "Отсутствует ключ текущего сеанса PAGEFORGE."

    def has_permission(self, request, view):
        supplied = request.headers.get("X-Pageforge-Token", "")
        return compare_digest(supplied.encode(), settings.API_TOKEN.encode())

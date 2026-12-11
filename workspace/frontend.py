import mimetypes

from django.conf import settings
from django.http import FileResponse, Http404, HttpResponse
from django.views.decorators.http import require_safe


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
        "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-src 'self'; frame-ancestors 'none'; object-src 'none'",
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

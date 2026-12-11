import base64
import mimetypes
import re
from urllib.parse import unquote, urljoin, urlsplit
from uuid import uuid4

from bs4 import BeautifulSoup
from django.db import transaction
from rest_framework.exceptions import ValidationError

from ..models import EditableField, Page, SiteTemplate
from .packages import CSS_URL, decode_html, local_reference, unpack


NODE = "data-pf-id"
PROPERTIES = {"text", "src", "alt", "href", "content"}
FIELD_KEY = re.compile(r"[a-z][a-z0-9_-]{0,63}")
NODE_KEY = re.compile(r"[a-zA-Z0-9_-]{1,80}")


def normalize(html):
    if not isinstance(html, str) or not html.strip() or len(html) > 2_000_000:
        raise ValidationError("HTML должен содержать от 1 до 2 000 000 символов.")
    soup = BeautifulSoup(html, "html.parser")
    ids = set()
    for element in soup.find_all(True):
        key = element.get(NODE)
        if not isinstance(key, str) or not NODE_KEY.fullmatch(key) or key in ids:
            key = uuid4().hex
            element[NODE] = key
        ids.add(key)
    return soup


def load_document(template: SiteTemplate):
    if template.working_html is not None:
        return template.working_html, template.bindings
    with template.source.open("rb") as source:
        soup = normalize(decode_html(source.read()))
    keys = set(template.fields.values_list("key", flat=True))
    bindings = [{"node": tag[NODE], "property": "text", "field": tag["data-seo-field"]}
                for tag in soup.find_all(attrs={"data-seo-field": True})
                if tag["data-seo-field"] in keys]
    return str(soup), bindings


def editor_data(data, template):
    soup = normalize(data.get("html"))
    fields = data.get("fields")
    bindings = data.get("bindings")
    if not isinstance(fields, list) or not isinstance(bindings, list) or len(fields) > 500 or len(bindings) > 5000:
        raise ValidationError("Проверьте список полей и привязок.")
    keys = set()
    for field in fields:
        if not isinstance(field, dict):
            raise ValidationError("Неверный формат поля.")
        key, label, default = (field.get(name) for name in ("key", "label", "default"))
        if (not isinstance(key, str) or not FIELD_KEY.fullmatch(key) or key in keys
                or not isinstance(label, str) or not label.strip() or len(label) > 150
                or not isinstance(default, str) or len(default) > 100_000):
            raise ValidationError("Проверьте уникальность ключей, названия и значения полей.")
        keys.add(key)
    if set(template.fields.values_list("key", flat=True)) - keys:
        raise ValidationError("Сохранённые поля должны оставаться в шаблоне, чтобы сохранить значения страниц.")
    for binding in bindings:
        if not isinstance(binding, dict) or any(not isinstance(binding.get(key), str) for key in ("node", "property", "field")):
            raise ValidationError("Неверный формат привязки.")
        if binding["field"] not in keys or binding["property"] not in PROPERTIES or not NODE_KEY.fullmatch(binding["node"]):
            raise ValidationError("Проверьте поля и свойства в привязках.")
    return str(soup), fields, bindings


@transaction.atomic
def save_editor(template, html, fields, bindings, name):
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 150:
        raise ValidationError("Укажите название шаблона длиной до 150 символов.")
    targets = [(item["node"], item["property"]) for item in bindings]
    if len(set(targets)) != len(targets):
        raise ValidationError("Уберите конфликтующие привязки перед сохранением.")
    for position, field in enumerate(fields):
        EditableField.objects.update_or_create(
            template=template, key=field["key"],
            defaults={"label": field["label"], "default": field["default"], "position": position},
        )
    template.name, template.working_html, template.bindings = name.strip(), html, bindings
    template.save(update_fields=["name", "working_html", "bindings"])


def asset_url(files, base, ref, kind):
    path = local_reference(base, ref)
    if not path:
        return ref if re.match(r"^data:(image/(png|jpeg|gif|webp|avif|x-icon)|font/[\w+-]+);base64,", ref, re.I) else ""
    mime = mimetypes.guess_type(path)[0] or ""
    if path not in files or not (mime.startswith(("image/", "font/")) or mime in {"application/font-woff", "application/vnd.ms-fontobject"}):
        return ""
    if kind == "image" and not mime.startswith("image/"):
        return ""
    return f"data:{mime};base64,{base64.b64encode(files[path]).decode('ascii')}"


def render_css(css, files, base, visited=frozenset()):
    def import_css(match):
        ref = next(group for group in match.groups() if group is not None)
        path = local_reference(base, ref.strip())
        if path not in files or path in visited or len(visited) >= 12:
            return ""
        return render_css(files[path].decode("utf-8-sig", errors="replace"), files, path, visited | {path})

    # Подставляем URL до распаковки импортов, чтобы не обрабатывать подставленный CSS второй раз.
    imported = []
    imports = re.compile(r"""@import\s+(?:url\(\s*['"]?([^)'"]+)['"]?\s*\)|['"]([^'"]+)['"])[^;]*;""", re.I)
    def placeholder(match):
        imported.append(import_css(match))
        return f"/*PAGEFORGE-IMPORT-{len(imported) - 1}*/"

    css = imports.sub(placeholder, css)
    css = CSS_URL.sub(lambda match: 'url("' + (asset_url(files, base, match[1].strip(), "any") or "data:,") + '")', css)
    return re.sub(r"/\*PAGEFORGE-IMPORT-(\d+)\*/", lambda match: imported[int(match[1])] if int(match[1]) < len(imported) else "", css)


def style_tag(soup, css):
    style = soup.new_tag("style")
    style.string = re.sub(r"</style", lambda match: r"\3c " + match[0][1:], css, flags=re.I)
    return style


def preview_link(href, current_path, paths):
    if not href or href.startswith("#"):
        return None
    try:
        target = urlsplit(href)
        if target.scheme or target.netloc:
            return None
        url = urlsplit(urljoin(current_path, href))
    except ValueError:
        return None
    page = paths.get(unquote(url.path).rstrip("/") or "/")
    return (page, unquote(url.fragment)) if page else None


def editor_preview(template, html, bindings, fields, project, page: Page | None = None, *, site=None):
    soup = BeautifulSoup(html, "html.parser")
    values = page.values if page else {}
    defaults = {(field["key"] if isinstance(field, dict) else field.key):
                (field["default"] if isinstance(field, dict) else field.default) for field in fields}
    nodes = {tag[NODE]: tag for tag in soup.find_all(attrs={NODE: True})}
    targets = set()
    for binding in bindings:
        node, prop, key = (binding[name] for name in ("node", "property", "field"))
        tag = nodes.get(node)
        if tag is None or key not in defaults or (node, prop) in targets:
            continue
        value = values.get(key, defaults[key])
        if prop == "text":
            tag.string = value
        else:
            tag[prop] = value
        targets.add((node, prop))

    if soup.find(attrs={"data-pf-site-list": True}) or soup.find(attrs={"data-pf-site-name": True}):
        from .starters import populate_site_lists

        populate_site_lists(soup, project, page, site)

    head = soup.head or soup.new_tag("head")
    if not soup.head:
        (soup.html or soup).insert(0, head)
    if page:
        title = head.find("title")
        if not title:
            title = soup.new_tag("title")
            head.append(title)
        if (title.get(NODE), "text") not in targets:
            title.string = page.meta_title or page.title
        description = head.find("meta", attrs={"name": "description"})
        if not description:
            description = soup.new_tag("meta", attrs={"name": "description"})
            head.append(description)
        if (description.get(NODE), "content") not in targets:
            description["content"] = page.meta_description

    files = {}
    if template.bundle:
        with template.bundle.open("rb") as archive:
            files = unpack(archive)
    base = template.entry
    for style in soup.find_all("style"):
        if style.string:
            style.replace_with(style_tag(soup, render_css(style.string, files, base)))
    for link in soup.find_all("link"):
        path = local_reference(base, str(link.get("href", "")))
        if "stylesheet" in link.get("rel", []) and path in files:
            style = style_tag(soup, render_css(files[path].decode("utf-8-sig", errors="replace"), files, path))
            if link.get("media"):
                style["media"] = link["media"]
            link.replace_with(style)
        else:
            link.decompose()
    if template.stylesheet:
        with template.stylesheet.open("rb") as stylesheet:
            head.append(style_tag(soup, render_css(stylesheet.read().decode("utf-8-sig"), files, base)))
    from .catalog import site_stylesheet

    project_css = site_stylesheet(project)
    if project_css:
        head.append(style_tag(soup, render_css(project_css, {}, "")))

    for tag in soup.find_all(["base", "script", "noscript", "iframe", "frame", "frameset", "object", "embed", "svg", "math"]):
        if tag.parent is not None:
            tag.decompose()
    for tag in soup.find_all("meta", attrs={"http-equiv": True}):
        tag.decompose()
    paths = {}
    current_path = "/"
    if site:
        _, rows = site
        for row in rows:
            target = row["page"]
            paths[row["site_path"].rstrip("/") or "/"] = target.pk
            paths[row["path"]] = target.pk
            if page and target.pk == page.pk:
                current_path = row["site_path"]
    for tag in soup.find_all(True):
        for attr in list(tag.attrs):
            if attr.startswith("on") or attr in {"srcset", "action", "formaction", "ping", "target", "download", "xlink:href", "autofocus", "data-pf-page", "data-pf-fragment"}:
                del tag[attr]
        if tag.has_attr("style"):
            tag["style"] = render_css(str(tag["style"]), files, base)
        for attr in ("src", "poster", "background"):
            if tag.has_attr(attr):
                url = asset_url(files, base, str(tag[attr]), "image")
                if url and tag.name in {"img", "input", "video", "body", "table", "td"}:
                    tag[attr] = url
                else:
                    del tag[attr]
        if tag.has_attr("href") and (tag.name not in {"a", "area"} or not str(tag["href"]).startswith("#")):
            link = preview_link(str(tag["href"]), current_path, paths) if tag.name in {"a", "area"} and site else None
            del tag["href"]
            if link:
                tag["href"] = "#"
                tag["data-pf-page"] = str(link[0])
                if link[1]:
                    tag["data-pf-fragment"] = link[1]

    policy = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"
    head.insert(0, soup.new_tag("meta", attrs={"http-equiv": "Content-Security-Policy", "content": policy}))
    if soup.html:
        return "<!doctype html>" + str(soup.html)
    body = soup.body
    if not body:
        body = soup.new_tag("body")
        for tag in list(soup.contents):
            if tag is not head and (getattr(tag, "name", None) or type(tag).__name__ == "NavigableString"):
                body.append(tag.extract())
    return f'<!doctype html><html lang="ru">{head}{body}</html>'

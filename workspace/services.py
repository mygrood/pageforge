from collections import defaultdict
import re

from bs4 import BeautifulSoup

from .models import Page, Project


def resource_tree(project: Project) -> list[dict]:
    children = defaultdict(list)
    for page in project.pages.all():
        children[page.parent_id].append(page)
    rows = []
    stack = [(page, 0, "") for page in reversed(children[None])]
    while stack:
        page, depth, prefix = stack.pop()
        path = f"{prefix}/{page.slug}"
        rows.append({"page": page, "depth": depth, "path": path})
        stack.extend((child, depth + 1, path) for child in reversed(children[page.pk]))
    return rows


def render_preview(page: Page) -> str:
    # Загружаемый HTML обрабатывается как данные, без выполнения шаблонного кода Django.
    with page.template.source.open("rb") as source:
        soup = BeautifulSoup(source.read().decode("utf-8-sig"), "html.parser")

    for field in page.template.fields.all():
        for element in soup.find_all(attrs={"data-seo-field": field.key}):
            element.string = page.values.get(field.key, field.default)

    if soup.head is None:
        head = soup.new_tag("head")
        (soup.html or soup).insert(0, head)
    if soup.title is None:
        soup.head.append(soup.new_tag("title"))
    soup.title.string = page.meta_title or page.title
    description = soup.head.find("meta", attrs={"name": "description"})
    if description is None:
        description = soup.new_tag("meta", attrs={"name": "description"})
        soup.head.append(description)
    description["content"] = page.meta_description
    if page.template.stylesheet:
        with page.template.stylesheet.open("rb") as stylesheet:
            style = soup.new_tag("style")
            # Экранируем закрывающий тег внутри загруженного CSS как CSS-последовательность.
            style.string = re.sub(r"</style", lambda match: r"\3c " + match[0][1:],
                                  stylesheet.read().decode("utf-8-sig"), flags=re.IGNORECASE)
            soup.head.append(style)

    for element in soup.find_all(["base", "script", "iframe", "object", "embed", "link"]):
        element.decompose()
    for element in soup.find_all("meta", attrs={"http-equiv": True}):
        element.decompose()
    for element in soup.find_all(["a", "area"]):
        element.attrs.pop("href", None)
        element.attrs.pop("xlink:href", None)

    # Srcdoc изолируется iframe, а политика запрещает обращения к внешним ресурсам.
    policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'"
    head = soup.head.extract()
    head.insert(0, soup.new_tag("meta", attrs={"http-equiv": "Content-Security-Policy", "content": policy}))
    body = soup.body
    if body is None:
        body = soup.new_tag("body")
        for node in list((soup.html or soup).contents):
            if getattr(node, "name", None) or type(node).__name__ == "NavigableString":
                body.append(node.extract())
    return f'<!doctype html><html lang="ru">{head}{body}</html>'

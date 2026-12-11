import io
import posixpath
import re
import zipfile
from pathlib import PurePosixPath
from urllib.parse import unquote, urlsplit

from bs4 import BeautifulSoup
from rest_framework.exceptions import ValidationError


MAX_BYTES = 40 * 1024 * 1024
MAX_FILES = 800
CSS_URL = re.compile(r"""url\(\s*['"]?([^)'"]+)['"]?\s*\)""", re.IGNORECASE)
CSS_IMPORT = re.compile(r"""@import\s+(['"])(.*?)\1""", re.IGNORECASE)


def clean_path(name):
    if not isinstance(name, str):
        raise ValidationError("Имя файла должно быть строкой.")
    name = name.replace("\\", "/")
    path = PurePosixPath(name)
    if (path.is_absolute() or ".." in path.parts or not path.parts
            or len(name) > 500 or any(":" in part or "\x00" in part for part in path.parts)):
        raise ValidationError("Пакет содержит недопустимый путь.")
    return str(path)


def local_reference(base, ref):
    try:
        url = urlsplit(ref)
    except ValueError:
        return None
    if url.scheme or url.netloc or not url.path:
        return None
    raw = unquote(url.path).replace("\\", "/")
    path = posixpath.normpath(raw.lstrip("/") if raw.startswith("/") else posixpath.join(posixpath.dirname(base), raw))
    return path if path != ".." and not path.startswith("../") else None


def unpack(source):
    try:
        with zipfile.ZipFile(source) as archive:
            entries = [item for item in archive.infolist() if not item.is_dir()]
            if len(entries) > MAX_FILES or sum(item.file_size for item in entries) > MAX_BYTES:
                raise ValidationError("Пакет должен содержать до 800 файлов общим объёмом до 40 МБ.")
            files = {}
            for item in entries:
                path = clean_path(item.filename)
                if path in files:
                    raise ValidationError("В пакете повторяется путь к файлу.")
                files[path] = archive.read(item)
            return files
    except (zipfile.BadZipFile, NotImplementedError, RuntimeError, OSError, UnicodeError) as exc:
        raise ValidationError("Не удалось прочитать ZIP. Проверьте архив и отключите шифрование.") from exc


def input_files(request):
    archive = request.FILES.get("archive")
    if archive:
        if archive.size > MAX_BYTES:
            raise ValidationError("Размер ZIP превышает 40 МБ.")
        return unpack(archive)
    uploads = request.FILES.getlist("files")
    paths = request.data.getlist("paths") if hasattr(request.data, "getlist") else []
    if not uploads or len(uploads) != len(paths):
        raise ValidationError("Выберите ZIP или папку с HTML.")
    if len(uploads) > MAX_FILES or sum(upload.size for upload in uploads) > MAX_BYTES:
        raise ValidationError("Пакет должен содержать до 800 файлов общим объёмом до 40 МБ.")
    files = {}
    for path, upload in zip(paths, uploads):
        normalized = clean_path(path)
        if normalized in files:
            raise ValidationError("В пакете повторяется путь к файлу.")
        files[normalized] = upload.read()
    return files


def encode_bundle(files):
    result = io.BytesIO()
    with zipfile.ZipFile(result, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, content in files.items():
            archive.writestr(path, content)
    return result.getvalue()


def decode_html(content):
    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValidationError("Сохраните входной HTML в кодировке UTF-8.") from exc


def inspect_bundle(files, entry):
    entries = sorted(path for path in files if path.lower().endswith((".html", ".htm")))
    if not entries:
        raise ValidationError("В пакете отсутствует HTML.")
    if entry and entry not in entries:
        raise ValidationError("Выберите входной HTML из списка.")
    if not entry:
        ordered = sorted(entries, key=lambda name: name.rsplit("/", 1)[-1].lower() != "index.html")
        for candidate in ordered:
            try:
                decode_html(files[candidate])
            except ValidationError:
                continue
            entry = candidate
            break
        if not entry:
            raise ValidationError("В пакете нет HTML в кодировке UTF-8.")
    soup = BeautifulSoup(decode_html(files[entry]), "html.parser")
    referenced = [(entry, str(tag[attr])) for tag in soup.find_all(True)
                  for attr in ("src", "href", "poster") if attr in tag.attrs]
    for tag in soup.find_all(["img", "source"], srcset=True):
        srcset = str(tag["srcset"])
        if not srcset.lstrip().startswith("data:"):
            referenced.extend((entry, ref.strip().split()[0]) for ref in srcset.split(",") if ref.strip())
    styles = [(entry, tag.get_text()) for tag in soup.find_all("style")]
    styles.extend((entry, str(tag["style"])) for tag in soup.find_all(style=True))
    styles.extend((path, data.decode("utf-8-sig", errors="replace")) for path, data in files.items() if path.lower().endswith(".css"))
    for path, css in styles:
        referenced.extend((path, ref.strip()) for ref in CSS_URL.findall(css))
        referenced.extend((path, ref.strip()) for _, ref in CSS_IMPORT.findall(css))
    missing = sorted({path for base, ref in referenced if (path := local_reference(base, ref)) and path not in files})
    return {"entry": entry, "entries": entries, "assets": sorted(set(files) - set(entries)), "missing": missing}

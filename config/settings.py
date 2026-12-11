import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
LOCAL_APP_DATA = os.environ.get("LOCALAPPDATA")
DEFAULT_DATA_DIR = Path(LOCAL_APP_DATA) / "PAGEFORGE" if LOCAL_APP_DATA else BASE_DIR / ".data"
DATA_DIR = Path(os.environ.get("PAGEFORGE_DATA_DIR", DEFAULT_DATA_DIR)).resolve()
DATA_DIR.mkdir(parents=True, exist_ok=True)
SECRET_KEY = secrets.token_hex(32)
API_TOKEN = os.environ.get("PAGEFORGE_API_TOKEN") or secrets.token_hex(32)
DEBUG = os.environ.get("PAGEFORGE_DEBUG") == "1"
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]", "testserver"]
ROOT_URLCONF = "workspace.api_urls"
INSTALLED_APPS = ["rest_framework", "workspace"]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": ["workspace.auth.LocalSession"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "UNAUTHENTICATED_USER": None,
}
DATABASES = {"default": {
    "ENGINE": "django.db.backends.sqlite3",
    "NAME": DATA_DIR / "pageforge.sqlite3",
    "OPTIONS": {"transaction_mode": "IMMEDIATE"},
}}
MEDIA_ROOT = DATA_DIR / "files"
DATA_UPLOAD_MAX_NUMBER_FILES = 800
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage", "OPTIONS": {"location": MEDIA_ROOT}},
}
LANGUAGE_CODE = "ru"
TIME_ZONE = "Europe/Moscow"
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

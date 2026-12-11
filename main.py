import argparse
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
from threading import Thread
from time import monotonic, sleep
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener

from django.core.management import call_command
from django.core.wsgi import get_wsgi_application
from waitress import create_server

ROOT = Path(__file__).resolve().parent
FRONTEND = ROOT / "frontend"
LOOPBACK = "127.0.0.1"


def wait_until_ready(url: str, process: subprocess.Popen | None = None) -> None:
    client = build_opener(ProxyHandler({}))
    deadline = monotonic() + 20
    while monotonic() < deadline:
        if process is not None and process.poll() is not None:
            raise RuntimeError(f"Vite завершился с кодом {process.returncode}.")
        try:
            with client.open(url, timeout=1) as response:
                if response.read() == b"ok":
                    return
        except (URLError, TimeoutError):
            pass
        sleep(0.1)
    raise RuntimeError(f"Сервер не ответил на проверку готовности: {url}")


def start_vite(api_url: str) -> tuple[subprocess.Popen, str]:
    portable_node = ROOT / ".tooling" / "node-v22.16.0-win-x64" / "node.exe"
    node = os.environ.get("PAGEFORGE_NODE") or (
        str(portable_node) if portable_node.is_file() else shutil.which("node")
    )
    vite = FRONTEND / "node_modules" / "vite" / "bin" / "vite.js"
    if not node or not vite.is_file():
        raise RuntimeError("Для development установите Node.js и выполните npm ci в папке frontend.")
    with socket.socket() as listener:
        listener.bind((LOOPBACK, 0))
        port = listener.getsockname()[1]
    process = subprocess.Popen(
        [node, str(vite), "--host", LOOPBACK, "--port", str(port), "--strictPort"],
        cwd=FRONTEND,
        env={**os.environ, "PAGEFORGE_API_URL": api_url},
    )
    return process, f"http://{LOOPBACK}:{port}"


def main() -> None:
    parser = argparse.ArgumentParser(description="Запуск настольного приложения PAGEFORGE")
    parser.add_argument("--dev", action="store_true", help="Vite с горячим обновлением и отладка WebView")
    parser.add_argument("--demo", action="store_true", help="Добавить демонстрационный проект при запуске")
    args = parser.parse_args()
    if not args.dev and not (FRONTEND / "dist" / "index.html").is_file():
        parser.error("Соберите фронтенд в папке frontend командой npm run build.")

    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    os.environ["PAGEFORGE_API_TOKEN"] = secrets.token_hex(32)
    if args.dev:
        os.environ["PAGEFORGE_DEBUG"] = "1"

    application = get_wsgi_application()
    call_command("migrate", interactive=False, verbosity=0)
    call_command("seed_library")
    if args.demo:
        call_command("seed_demo_site")
    server = create_server(application, host=LOOPBACK, port=0, channel_timeout=30)
    worker = Thread(target=server.run, name="pageforge-http")
    worker.start()
    api_url = f"http://{LOOPBACK}:{server.effective_port}"
    vite = None
    try:
        wait_until_ready(f"{api_url}/api/health/")
        window_url = api_url
        if args.dev:
            vite, window_url = start_vite(api_url)
            wait_until_ready(f"{window_url}/api/health/", vite)

        import webview

        webview.create_window("PAGEFORGE", window_url, width=1320, height=850, min_size=(900, 620))
        webview.start(gui="edgechromium", debug=args.dev)
    finally:
        if vite is not None:
            vite.terminate()
            try:
                vite.wait(timeout=5)
            except subprocess.TimeoutExpired:
                vite.kill()
                vite.wait()
        server.close()
        worker.join(timeout=5)
        server.task_dispatcher.shutdown()


if __name__ == "__main__":
    main()

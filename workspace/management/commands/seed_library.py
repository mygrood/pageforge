from django.core.management.base import BaseCommand

from workspace.template_library.catalog import seed_library


class Command(BaseCommand):
    help = "Регистрирует комплект шаблонов в общей библиотеке."

    def handle(self, *args, **options):
        count = seed_library()
        if count:
            self.stdout.write(f"Добавлено шаблонов: {count}.")

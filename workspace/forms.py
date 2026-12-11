from django import forms
from django.core.validators import FileExtensionValidator

from .models import EditableField, Page, Project, SiteTemplate


class ProjectForm(forms.ModelForm):
    class Meta:
        model = Project
        fields = ["name", "domain", "description"]


class TemplateForm(forms.ModelForm):
    source = forms.FileField(label="HTML-файл (UTF-8)", validators=[FileExtensionValidator(["html", "htm"])])
    stylesheet = forms.FileField(label="CSS-файл (UTF-8)", required=False, validators=[FileExtensionValidator(["css"])])

    class Meta:
        model = SiteTemplate
        fields = ["name", "source", "stylesheet"]

    def clean(self):
        cleaned = super().clean()
        for name in ("source", "stylesheet"):
            upload = self.files.get(name)
            if upload and name in cleaned:
                try:
                    upload.read().decode("utf-8-sig")
                except UnicodeDecodeError:
                    self.add_error(name, "Сохраните файл в кодировке UTF-8.")
                finally:
                    upload.seek(0)
        return cleaned


class FieldForm(forms.ModelForm):
    class Meta:
        model = EditableField
        fields = ["key", "label", "default"]

    def clean_key(self):
        key = self.cleaned_data["key"]
        matches = self.instance.template.fields.filter(key=key)
        if matches.exclude(pk=self.instance.pk).exists():
            raise forms.ValidationError("В этом шаблоне уже есть поле с таким ключом.")
        return key


class PageForm(forms.ModelForm):
    class Meta:
        model = Page
        fields = ["title", "slug", "parent", "template", "position", "published", "meta_title", "meta_description"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        project = self.instance.project
        parents = project.pages.all()
        self.fields["parent"].queryset = parents.exclude(pk=self.instance.pk)
        self.fields["template"].queryset = project.templates.all()

    def clean(self):
        cleaned = super().clean()
        parent = cleaned.get("parent")
        ancestor = parent
        seen = {self.instance.pk}
        while ancestor:
            if ancestor.pk in seen:
                self.add_error("parent", "Нельзя переместить страницу в её собственную ветку.")
                break
            seen.add(ancestor.pk)
            ancestor = ancestor.parent
        slug = cleaned.get("slug")
        if slug and self.instance.project.pages.filter(parent=parent, slug=slug).exclude(pk=self.instance.pk).exists():
            self.add_error("slug", "Такой адресный сегмент уже используется в этой ветке.")
        return cleaned


class ContentForm(forms.Form):
    def __init__(self, *args, page: Page, **kwargs):
        super().__init__(*args, **kwargs)
        for field in page.template.fields.all():
            self.fields[field.key] = forms.CharField(
                label=field.label, required=False, widget=forms.Textarea(attrs={"rows": 3}),
                initial=page.values.get(field.key, field.default),
            )

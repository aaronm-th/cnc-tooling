from django.contrib import admin

from .models import Machine, Tool


class ToolInline(admin.TabularInline):
    model = Tool
    extra = 0


@admin.register(Machine)
class MachineAdmin(admin.ModelAdmin):
    list_display = ('name', 'kind', 'control', 'location')
    list_filter = ('kind',)
    inlines = [ToolInline]


@admin.register(Tool)
class ToolAdmin(admin.ModelAdmin):
    list_display = ('machine', 'number', 'name', 'kind', 'diameter', 'corner_radius')
    list_filter = ('machine', 'kind')
    search_fields = ('name', 'holder')

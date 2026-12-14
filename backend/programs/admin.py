from django.contrib import admin

from .models import Program, Revision


class RevisionInline(admin.TabularInline):
    model = Revision
    extra = 0
    fields = ('version', 'comment', 'author', 'created_at')
    readonly_fields = ('version', 'comment', 'author', 'created_at')
    can_delete = False
    show_change_link = True


@admin.register(Program)
class ProgramAdmin(admin.ModelAdmin):
    list_display = ('number', 'name', 'machine', 'part_number', 'status', 'version', 'updated_at')
    list_filter = ('status', 'machine')
    search_fields = ('number', 'name', 'part_number', 'customer')
    inlines = [RevisionInline]


@admin.register(Revision)
class RevisionAdmin(admin.ModelAdmin):
    list_display = ('program', 'version', 'author', 'comment', 'created_at')
    search_fields = ('program__name', 'program__number')

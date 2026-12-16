from django.contrib import admin

from .models import Attachment, Material, Order


class AttachmentInline(admin.TabularInline):
    model = Attachment
    extra = 0
    fields = ('name', 'kind', 'description', 'size', 'created_at')
    readonly_fields = ('size', 'created_at')


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ('number', 'title', 'customer', 'part_number', 'status', 'due_date', 'updated_at')
    list_filter = ('status',)
    search_fields = ('number', 'title', 'customer', 'part_number', 'customer_order')
    inlines = [AttachmentInline]


@admin.register(Material)
class MaterialAdmin(admin.ModelAdmin):
    list_display = ('number', 'name', 'group', 'density', 'builtin')
    list_filter = ('group', 'builtin')
    search_fields = ('number', 'name', 'aliases')

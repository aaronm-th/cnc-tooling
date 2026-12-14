from django.contrib import admin

from .models import Profile


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    list_display = ('name', 'short', 'color', 'created_at')
    search_fields = ('name', 'short')

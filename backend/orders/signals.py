from django.db.models.signals import post_delete
from django.dispatch import receiver

from .models import Attachment, MeasureDocument, MeasureRevision


@receiver(post_delete, sender=Attachment)
def delete_file(sender, instance: Attachment, **kwargs):
    """Datei vom Datenträger löschen – aber nur, wenn kein anderer Anhang (z. B. Wiederholauftrag) sie noch nutzt."""
    name = instance.file.name
    if name and not Attachment.objects.filter(file=name).exists():
        instance.file.storage.delete(name)


@receiver(post_delete, sender=MeasureRevision)
def delete_measure_file(sender, instance: MeasureRevision, **kwargs):
    """Wie bei Anhängen: Wiederholaufträge nutzen dieselbe Datei mit."""
    name = instance.file.name
    if name and not MeasureRevision.objects.filter(file=name).exists():
        instance.file.storage.delete(name)


@receiver(post_delete, sender=MeasureDocument)
def delete_measure_document_file(sender, instance: MeasureDocument, **kwargs):
    name = instance.file.name
    if name and not MeasureDocument.objects.filter(file=name).exists():
        instance.file.storage.delete(name)

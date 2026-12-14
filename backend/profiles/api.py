from typing import List

from django.shortcuts import get_object_or_404
from ninja import Router

from .models import Profile
from .schemas import ProfileIn, ProfileOut

router = Router(tags=["Profile"])


@router.get("/", response=List[ProfileOut])
def list_profiles(request):
    return Profile.objects.all()


@router.post("/", response=ProfileOut)
def create_profile(request, data: ProfileIn):
    return Profile.objects.create(**data.dict())


@router.put("/{int:profile_id}/", response=ProfileOut)
def update_profile(request, profile_id: int, data: ProfileIn):
    profile = get_object_or_404(Profile, id=profile_id)
    for attr, value in data.dict().items():
        setattr(profile, attr, value)
    profile.save()
    return profile


@router.delete("/{int:profile_id}/")
def delete_profile(request, profile_id: int):
    # Programme bleiben erhalten, der Bearbeiter wird dort auf "leer" gesetzt
    get_object_or_404(Profile, id=profile_id).delete()
    return {"success": True}

"""Saved animation specs.  The spec, not the rendered frames, is the source:
a movie on the device can always be rendered again from it."""
from __future__ import annotations

import time
import uuid
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import STORAGE_KEY, STORAGE_VERSION


class AnimationStore:
    def __init__(self, hass: HomeAssistant) -> None:
        self._store: Store[dict[str, Any]] = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self.animations: dict[str, dict[str, Any]] = {}

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        self.animations = data.get("animations", {})

    def _save(self) -> None:
        self._store.async_delay_save(lambda: {"animations": self.animations}, 1)

    def list(self) -> list[dict[str, Any]]:
        return sorted(self.animations.values(), key=lambda a: a.get("name", "").lower())

    def save(self, anim: dict[str, Any]) -> dict[str, Any]:
        anim = dict(anim)
        anim["id"] = anim.get("id") or uuid.uuid4().hex
        old = self.animations.get(anim["id"], {})
        # Which device movie was rendered from this spec, kept across edits.
        anim.setdefault("movie_uid", old.get("movie_uid"))
        anim["updated"] = time.time()
        self.animations[anim["id"]] = anim
        self._save()
        return anim

    def set_movie(self, anim_id: str, movie_uid: str) -> None:
        if anim_id in self.animations:
            self.animations[anim_id]["movie_uid"] = movie_uid
            self.animations[anim_id]["uploaded"] = time.time()
            self._save()

    def delete(self, anim_id: str) -> bool:
        if self.animations.pop(anim_id, None) is None:
            return False
        self._save()
        return True

"""Constants for Twinkly 3D."""
from datetime import timedelta

DOMAIN = "twinkly3d"
PLATFORMS = ["light", "select", "sensor", "switch"]
UPDATE_INTERVAL = timedelta(seconds=30)

STORAGE_KEY = "twinkly3d.animations"
STORAGE_VERSION = 1

CARD_URL = "/twinkly3d_static"

# A real-time session ends by itself when the editor stops sending frames:
# a closed browser tab must not leave the tree frozen on the last frame.
RT_IDLE_SECONDS = 2.5

# Measured: a 60-frame movie took 63 frames of 'available_frames'.
MOVIE_FRAME_OVERHEAD = 3

MODES = ["color", "demo", "effect", "movie", "off", "playlist"]

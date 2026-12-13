# Credits

Pitwall is drawn in code. There are no third-party models, textures, audio files, or images, and nothing in the game is an AI-generated image, texture, video, or model.

Asphalt, kerbs, grass, gravel, walls, cars, garages, trees, and the grandstands are meshes and materials built at runtime. The sky is Godot's procedural sky. Crew figures, detached panels, sparks, smoke, rain streaks, spray, grandstands, floodlights, and the car bodies are the same kind of runtime meshes. Nothing here is a downloaded or generated asset.

## Fonts

| Font | License | Source |
| --- | --- | --- |
| Barlow Condensed | SIL Open Font License 1.1 | [The Barlow Project](https://github.com/jpt/barlow), files from [fontsource](https://github.com/fontsource/font-files) |
| IBM Plex Mono | SIL Open Font License 1.1 | [IBM Plex](https://github.com/IBM/plex), files from [fontsource](https://github.com/fontsource/font-files) |

## Engine

| Software | License | Source |
| --- | --- | --- |
| Godot Engine 4.7 | MIT | https://github.com/godotengine/godot |
| Jolt Physics | MIT | https://github.com/jrouwe/JoltPhysics — bundled with Godot and used as the 3D physics engine |

Godot and Jolt are not vendored in this repo. Install the editor, or let CI download the official build.

## Browser prototype

`web-prototype/` is the earlier game. It is also drawn in code (no downloaded models or textures). Its libraries:

| Package | License | Source |
| --- | --- | --- |
| three | MIT | https://github.com/mrdoob/three.js |
| @dimforge/rapier3d-compat | Apache-2.0 | https://github.com/dimforge/rapier |
| vite | MIT | https://github.com/vitejs/vite |
| typescript | Apache-2.0 | https://github.com/microsoft/TypeScript |
| Barlow Condensed, IBM Plex Mono | SIL OFL 1.1 | same families as above, via `@fontsource` |

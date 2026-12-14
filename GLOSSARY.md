# Artifacts

Artifacts keeps versioned documents that agents write and people read in the panel, the publication page, and the mobile app.

## Language

**Artifact**:
A retained, versioned piece of content owned by one person, with an immutable history of revisions.
_Avoid_: File, note, doc

**Page**:
An artifact whose content is the value and whose look comes from the platform, so it follows the platform's current design, shaped by its theme.
_Avoid_: Wiki entry, note

**Theme**:
The named look of a page or Markdown, `catppuccin` by default or one of the alternative themes `editorial`, `technical`, `modern`, `bold` and `elegant` when the user asks for one, with an accent and a shape that it validates. The platform turns it into colors, fonts and shapes in both appearances.
_Avoid_: Direction, style, skin

**Enhancement**:
The platform's own script that adds behavior to a page already drawn in full on the server: sorting and filtering tables, copying code, chart tooltips, tabs and the current section of the table of contents. The panel and the publication serve it only to Chrome 152 and newer, where the connection allowlist is verified, and every other engine reads the static page there. An export carries it, so any browser that opens the export with scripts on runs it.
_Avoid_: Hydration, interactivity, author script

**Direction**:
The legacy read format of a page's look: a ground, an accent, a type pairing and a shape. Pages written between #324 and themes stored one. It still renders, and no write takes it.
_Avoid_: Theme

**Document**:
An artifact that carries its own look inside its content, so each revision renders the same forever.
_Avoid_: Report, standalone artifact

## Reading

**Read mode**:
The way of reading artifacts one after another: a reading list beside a reader. It is the panel's home page, named "Modo lectura", and the mobile app's main screen.
_Avoid_: Library, reader page, reading view

**Reading list**:
The artifacts that read mode steps through, narrowed by status, project scope and a search.
_Avoid_: Library list, feed

**Reader**:
The part of read mode that shows one artifact's document with its status, revision and actions.
_Avoid_: Viewer, preview pane

**Appearance**:
The light or dark look the owner picks in the panel. Documents shown in the panel take it, and pages outside the panel take the device's appearance.
_Avoid_: Theme (a page's named look), dark mode, light mode (a mode is read mode), color scheme

**Preview grant**:
A short-lived, single-use permission to read one revision of an artifact on the publication origin.
_Avoid_: Preview token, signed URL

## Access

**Owner**:
The user who owns an artifact and may read every revision, publish it and share it.

**Shared user**:
A user the owner shared an artifact with, who may read only its published revision.
_Avoid_: Viewer, guest

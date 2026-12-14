# Beginner visual explanations

When the user requests a visual HTML explanation for a beginner, assume no prior knowledge. Identify the topic from the conversation. Ask for it only if it is missing or ambiguous.

Build a visual sequence with one idea per scene. Start with a concrete example the reader can recognize, then show how the parts connect or change. Use large illustrations, diagrams, or pictures to carry the explanation. Decorative icons and oversized headings do not replace explanatory images.

Pair each visual with a short heading and a brief caption. Use familiar words and define necessary terms where they first appear. Keep labels close to what they explain. Preserve essential qualifications and the limits of an analogy even when the user asks for few words.

In a page, draw diagrams with `<svg>` and attach raster images as image files named by `<img src>`. In a Document, use inline SVG or CSS and embed images as `data:` URIs. Use raster images when the subject benefits from illustrations or photographs, resized and compressed to fit the snapshot budget while keeping details readable. If image tools are unavailable, use a clear diagram when it can convey the concept faithfully. Report any requested imagery you cannot provide.

Make the main visual dominant and its labels legible on narrow and wide screens. Give meaningful images text alternatives. Add interaction, which needs a Document, only when it helps the reader understand a relationship or change. Keep the core explanation accessible without operating a control.

Before saving, check that the sequence explains the topic with its pictures and short captions, without a separate essay. For a Document, apply the [interface guidelines](interface-checks.md) visual checks and report any checks you could not run.

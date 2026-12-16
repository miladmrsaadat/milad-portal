# Suno Visuals capability verification

Checked: 2026-12-16. This note records product facts used by the Portal Cover Art Lab. It does not establish a live Portal connection.

## Confirmed in official Suno sources

- Suno Visuals can create images from text prompts and reference images. Its image modes are Fast (1K), Standard (1K), and Max (2K). The image guide lists Square (1:1), Portrait (9:16), and Landscape (16:9) ratios [1].
- The guide documents up to four reference images, prompt development with Magic Wand and Style Guide, and editing an existing image by text while keeping the original unchanged [1].
- Suno describes a Visuals library for viewing, downloading, sharing, and continuing work on images [2].
- The official Suno MCP is hosted at `https://api.suno.com/mcp`. Setup requires a user to connect and approve their Suno account in a supported assistant. Suno says MCP actions use that account and its credits [3].

## Session and product boundaries

- No Suno MCP server or Suno-specific tool was available in this Manus session when checked. The official remote MCP was not connected, authenticated, or called.
- The public Visuals pricing page returned only a generic signed-out shell in this environment. Portal credit balances and separate visual/song credit counts cannot be read here.
- No image generation, edit, library sync, Suno account access, or credit consumption was attempted.
- Until an authorized connector and runtime schema are available, Portal actions must stay `not_connected` / `manual_required`. Local prompt drafts, private user imports, approvals, and Portal-only cover assignments are not proof of Suno generation or library sync.

## References

[1]: https://help.suno.com/en/articles/14661313 "Image creation, settings, prompting, references, and editing"
[2]: https://help.suno.com/en/articles/14661121 "Suno Visuals overview and library"
[3]: https://help.suno.com/en/articles/14551425 "Suno MCP setup"
[4]: https://suno.com/mcp "Official Suno MCP landing page"
[5]: https://suno.com/pricing/visuals "Suno Visuals pricing page"

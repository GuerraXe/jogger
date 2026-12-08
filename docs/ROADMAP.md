# Roadmap

## Done (phases 1–7)

1. **Foundation**: Vite, React, TypeScript, Tailwind app shell; IndexedDB with migrations; brand; PWA; hash routing for GitHub Pages.
2. **Material pipeline**: PDF, DOCX, PPTX, TXT and Markdown extraction; the curriculum analyser; the editable setup screen with sources, coverage, objectives and problems.
3. **Learning loop**: lessons, 12 question formats, grading, practice, recall, the skill-tree course map.
4. **Adaptivity**: SM-2 review, the 7-state mastery model, misconception detection and Fix-it lessons, boss battles, Focus mode.
5. **Game layer**: XP, levels and accents, Daily Run streak and freezes, daily quests, Milestones.
6. **AI (optional)**: 10 validated tools via a Cloudflare Worker; AI explanations, grading, question generation, review planning, coaching and the tutor; an offline search fallback.
7. **Polish and delivery**: analytics, settings, export and import, accessibility pass, unit, UI and e2e tests, deploy workflow, docs.

## Known limitations

- Scanned PDFs need OCR before import. No OCR is bundled, because it would add tens of MB.
- Equations in PDFs are extracted as plain text; complex math layout can come out garbled.
- Reminders only fire while the app is open or installed. Web push would need a server.
- The Worker's rate limit is per instance, not global. Use Cloudflare's rate-limiting rules for a hard cap.
- Data stays in one browser. Use export and import to move it between devices.

## Ideas

- Sync through a user-owned storage backend (for example a WebDAV folder or a GitHub Gist).
- Image-occlusion cards from diagrams in slides.
- An OCR plugin loaded on demand.
- Shared course packs, exported without progress.
- More AI providers behind the same Worker contract.

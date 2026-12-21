## Summary

<!-- Briefly describe what this pull request changes and why. -->

## Related Issue

<!-- Closes #... (if applicable) -->

## Verification Checklist

- [ ] `npm run verify:production` passes locally (`tsc --noEmit` strict, `vite build`, artifact checks, and all automated tests)
- [ ] Preserves 100% local-first / offline architecture (no external telemetry, paid APIs, or mandatory backend)
- [ ] Preserves strict 1-page A4 rule (no silent truncation; white A4 sheet in dark mode)
- [ ] Preserves Neutral Light + True Black (`#000000`) Dark palettes, Royal Blue (`#4169E1`) accents, and official brand assets
- [ ] Verified keyboard accessibility (`Tab`, `Escape`) and responsive layout (mobile + desktop)
- [ ] Confirmed no credentials, `.env` secrets, real plant backups, or internal workspace files are included

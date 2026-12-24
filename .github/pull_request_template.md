## Summary

<!-- Briefly describe what changed and why. -->

## Scope & documentation

- [ ] Matches `docs/FEATURES.md` (no unintended scope creep, no separate Guardian Portal).
- [ ] `docs/FEATURES.md` and `README.md` remain consistent if requirements or recipients changed.
- [ ] `docs/Ambition_Chemistry_Classes_Feature_List.pdf` is untouched.
- [ ] Planned behavior is clearly distinguished from implemented behavior.

## Security & privacy check

- [ ] No hardcoded secrets, keys, tokens, static OTPs, auth bypasses, or real student/guardian PII.
- [ ] Permissions, guardian-to-student links, batch membership, and payment verification are enforced server-side.
- [ ] Guardians remain restricted to viewing linked records and paying fees (no edits to attendance/academics).
- [ ] Logs, fixtures, and errors omit OTPs, credentials, photos, receipts, and precise GPS coordinates.
- [ ] Applicable items in `.agents/SECURITY.md` and `.agents/README.md` were reviewed.

## Verification

<!-- List commands/checks actually run and anything left unverified. -->

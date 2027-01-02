# Working notes for Siwu Connect

## The founder's standing instructions
- **Put every change live** (`npm run deploy:site`, then the live check) once the tests pass, unless the founder says not to for that change.
- **Don't put the admin interface live to everyone yet.** The classic look (`useClassicLook` in `apps/web/src/lib/look.ts`) stays Super Admin only until the founder says otherwise. The photo-cards look (`CARDS_FOR_EVERYONE`) is what everyone sees, and must stay switchable back.
- After a change to `firebase/firestore.rules` or the indexes, tell the founder to tap the **"An update needs setup"** banner once.
- Don't upload a new Android build while a Google Play review is pending.

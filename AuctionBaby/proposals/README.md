# Changes waiting for the owner's OK

Pushing anything under `AuctionBaby/web/` publishes it live, so proposals wait here as patches.

## short-signup.patch (applied, owner said go live)
Signup becomes two short screens: account, then side + name + birthday. Adds the missing Edit profile screen (`#/edit`) and a "Finish your profile" card. No backend change.

To undo it: `git apply -R AuctionBaby/proposals/short-signup.patch`, then raise the cache version in `sw.js`. The test (`short-signup.test.js`) uses a fake backend and expects the patched app in a `web-next/` folder beside it.

## welcome-screen.patch (applied Jan 1, owner said yes)
A full-photo welcome screen before the signup form, which moves to `#/join`. Adds a Back button and a "Welcome back" version of the form. Test: `welcome-screen.test.js`, same setup as above.

## hotdog-rating.patch (live: server deployed by the owner, app published Jan 1 Vancouver time)
Women rate a date by making his hot dog longer or shorter (slider or swipe up/down). Starts at 6 inches, 1 to 12, up to 3 inches per date, one rating per pair. His size only moves after every 3 ratings so he can't tell who rated him.

Order: deploy the matching Worker (table in `auth/migrations/017_add_hotdog_ratings.sql`), then apply the patch. Until the server sends sizes the rating itself stays hidden, but the welcome slide and tour would already mention it. Tests: `matching/test/hotdog.test.mjs` (args: matching dir, auth dir, migration file) and `hotdog-rating.test.js`.

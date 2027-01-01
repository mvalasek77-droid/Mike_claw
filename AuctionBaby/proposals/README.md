# Changes waiting for the owner's OK

Pushing anything under `AuctionBaby/web/` publishes it live, so proposals wait here as patches.

## short-signup.patch (applied, owner said go live)
Signup becomes two short screens: account, then side + name + birthday. Adds the missing Edit profile screen (`#/edit`) and a "Finish your profile" card. No backend change.

To undo it: `git apply -R AuctionBaby/proposals/short-signup.patch`, then raise the cache version in `sw.js`. The test (`short-signup.test.js`) uses a fake backend and expects the patched app in a `web-next/` folder beside it.

## welcome-screen.patch (applied Jan 1, owner said yes)
A full-photo welcome screen before the signup form, which moves to `#/join`. Adds a Back button and a "Welcome back" version of the form. Test: `welcome-screen.test.js`, same setup as above.

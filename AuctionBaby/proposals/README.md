# Changes waiting for the owner's OK

Pushing anything under `AuctionBaby/web/` publishes it live, so proposals wait here as patches.

## short-signup.patch
Signup becomes two short screens: account, then side + name + birthday. Adds the missing Edit profile screen (`#/edit`) and a "Finish your profile" card. No backend change.

Apply with `git apply AuctionBaby/proposals/short-signup.patch`. The test (`short-signup.test.js`) uses a fake backend and expects the patched app in a `web-next/` folder beside it.

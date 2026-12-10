# BoxCall — App Store resubmission handoff (as of Nov 29, 2026)

> **Update Nov 29:** Steps 1–4 are done. All three subscriptions are Ready
> for Review and in the draft submission, Canada is included, and a sandbox
> purchase of all three tiers succeeded with the US sandbox tester. **Next: step 5.** Before
> submitting, confirm with Mike whether the version should release
> automatically or manually after approval.

## Latest: Terms of Use link missing (Dec 9, 2026)

Automated rejection: the subscriptions need "a functional link to the Terms
of Use (EULA) in the app metadata". This is metadata only. The paywall in
build 7 already links Terms of Service and Privacy Policy (Guideline 3.1.2),
so **no new build is needed**.

Fix, in App Store Connect:
1. **Apps → BoxCall → iOS App 1.0 → Description.** Edit the live text in
   place. Don't paste `appstore/description.txt`: that file is an older,
   longer draft, not the live listing. Add this just above the
   "not a betting app / 13+" line:
   ```
   SUBSCRIPTIONS
   Payment is charged to your Apple Account at confirmation. Subscriptions renew monthly unless cancelled at least 24 hours before the period ends; manage or cancel in your App Store account settings.
   Terms of Use (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/
   ```
   **Done Dec 9** (en-US is the only localization). The privacy link was
   added inline too.
2. **App Information:** Privacy Policy URL is set (`boxcall-privacy.html`,
   HTTP 200). The License Agreement stays Apple's standard one. **Done.**
3. **Resubmit.** Submission `d19b57e9` holds iOS 1.0 (7), the three
   subscriptions and the group. Resubmit stays greyed out while the version
   item reads REJECTED. **Last time, waiting didn't flip it. Clicking
   "Update Review" on the rejected iOS 1.0 item turned it to Ready for
   Review.** Do that, then click Resubmit and check that all items read
   Waiting for Review.

Reply (**sent Dec 9**): "Added a link to Apple's standard Terms of Use (EULA) to the
App Description for every localization. The app's paywall also links Terms
and Privacy Policy. Thank you."

## The rejection

- **Submission:** BoxCall 1.0 (build 7), reviewed Nov 25, 2026
- **Device:** iPad Air 11-inch (M3), iPadOS 27.2.1
- **Guideline 2.1(b), App Completeness:** "The In-App Purchase products in the
  app exhibited one or more bugs… Upgrade process returned an error."

**Root cause:** BoxCall's three subscriptions had never been created in App
Store Connect. The app asked the App Store for products that didn't exist, got
nothing back, and showed an error. The app code is correct; only App Store
Connect setup was missing. **No new build is needed: resubmit build 7.**

## Already done

- Paid Apps Agreement: **Active**.
- Subscription group **BoxCall Membership** created, with three monthly
  auto-renewable subscriptions:

| Level | Name | Product ID | Price |
|---|---|---|---|
| 1 | Mogul | `com.boxcall.sub.mogul.monthly` | $14.99 |
| 2 | Producer's Pass | `com.boxcall.sub.producers_pass.monthly` | $9.99 |
| 3 | Backstage | `com.boxcall.sub.backstage.monthly` | $3.99 |

- Names, descriptions and prices entered. All three are available in 174 of
  175 countries. **Canada is the one excluded.**
- Mogul shows **Ready to Submit**.

## Still to do, in order

1. **Make sure all three subscriptions say "Ready to Submit".** Each one needs
   a review screenshot of the paywall (Profile → Upgrade) under Review
   Information. One image works for all three.
2. **Decide on Canada.** Add it to all three subscriptions unless it was left
   out on purpose.
3. **Get one sandbox purchase to succeed.** The current test fails on both
   Mogul and Backstage with "You are not authorized to make purchases of this
   InApp in Sandbox… This Apple Account doesn't have permission to make In-App
   Purchases." Since the subscriptions are fine, the buying account is the
   problem. Check in this order:
   - **Account country:** if it's Canada, that's the cause (see step 2), or
     test with a sandbox tester set to the United States.
   - **Account type:** create a new sandbox tester (Users and Access → Sandbox
     → Test Accounts) with an email that has never been an Apple ID. Sign in
     on the iPad under Settings → Developer → Sandbox Apple Account.
4. **Attach all three subscriptions to version 1.0.** On the version page, in
   "In-App Purchases and Subscriptions", click + and select all three.
5. **Resubmit build 7** with the reply below.

## Submitting: subscriptions must go in with the app version

If App Store Connect says "Your auto-renewable subscription must be submitted
with its subscription group" or "add an app version for the selected
platform", the subscriptions are being submitted on their own. An app's first
subscriptions can only be submitted together with an app version.

This account's version page has no In-App Purchases section. The
subscriptions go into the rejected submission instead.

**Status Nov 29, evening:**
- The reply has been sent.
- The group, its English localization and all three subscriptions are
  complete.
- Build 7 is attached to version 1.0.
- Release is set to automatic.
- Rejected submission `0e4b17fd` holds the app version.
- Draft `d19b57e9` holds only the three subscriptions.
- Draft `6e05362d` is empty. It was created by accident and is harmless;
  dismiss it in the Draft Submissions drawer.

1. **Wait for the rejection to clear.** After the reply posts, the version
   changes from REJECTED to READY_FOR_REVIEW and **Resubmit to App Review**
   becomes clickable. Reload the submission page until it does.
2. **Check what submission `0e4b17fd` contains before clicking.** It must
   list **iOS 1.0 (7) and all three subscriptions**.
3. **If the subscriptions aren't listed:**
   1. Open draft `d19b57e9` and remove the three subscriptions.
   2. On each subscription's page, click **Add for Review**. It should now
      add to `0e4b17fd`.
   3. Check again that `0e4b17fd` lists all four items.
4. **Resubmit.** Click **Resubmit to App Review** and confirm.
5. **Check the result.** The version and all three subscriptions show
   "Waiting for Review".

**Why step 2 matters:** if only the app version is resubmitted, Apple can
approve the app without approving the subscriptions. With automatic release,
BoxCall would then go live with subscriptions nobody can buy. If there's any
doubt, switch the version to **Manually release this version** first.

## Rules

- **Product IDs can never be changed or reused once saved.** Don't create
  replacements or edit them.
- **Don't send the reply until a sandbox purchase has gone through.** Item 4
  in it must be true when sent.
- No code change or new build is needed for this rejection.

## Reply to App Review (Resolution Center)

Hello App Review team,

Thank you for testing build 7 and for the clear description of the upgrade
error.

The cause was on our side in App Store Connect: BoxCall's three subscription
products had not been created, so StoreKit had nothing to return and the
paywall correctly showed an error. My earlier note for build 5 suggested the
products were still in review. That was wrong, and I apologize for the
confusion.

I've now done the following:

1. Created the "BoxCall Membership" subscription group with three monthly
   auto-renewable subscriptions:
   - com.boxcall.sub.backstage.monthly — Backstage, $3.99/month
   - com.boxcall.sub.producers_pass.monthly — Producer's Pass, $9.99/month
   - com.boxcall.sub.mogul.monthly — Mogul, $14.99/month
2. Completed their metadata and review screenshots, and attached all three to
   this submission.
3. Confirmed the Paid Apps Agreement is active.
4. Purchased each tier successfully in the sandbox with a US sandbox tester:
   Backstage, then upgrades to Producer's Pass and Mogul, each activating
   right away.

The app binary is unchanged, so I'm resubmitting build 7. To test: Profile tab
→ Upgrade → Subscribe on any plan.

Thank you,

Mike Valasek
Developer, BoxCall

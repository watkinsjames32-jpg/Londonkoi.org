# FaceTime direct-download checkout

This change adds a separate $0.99 USD FaceTime single to the existing storefront. Existing Bandcamp, merchandise and other PayPal listings remain unchanged. The new button is hidden until the required environment variables and private music file are present. Do not deploy or test with real customer funds until the sandbox test succeeds.

## Netlify setup and sandbox test

1. Verify the Netlify project serving londonkoi.org is astonishing-churros-3eeae5 and that GitHub deploy previews are enabled. If the project slug differs, adjust the host guard in the function before testing.
2. Set these Netlify environment variables in the deploy-preview context, scoped to Functions (not the public HTML or GitHub):
   - PAYPAL_MODE=sandbox
   - PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET: sandbox PayPal REST application credentials.
   - MUSIC_DOWNLOAD_SECRET and MUSIC_UPLOAD_SECRET: distinct cryptographically random values, at least 32 characters each. Mark secret and keep each private.
3. Deploy this branch as a preview. In the preview, visit /music-upload.html and enter the private upload key; select the full authorized FaceTime.mp3 (up to 12 MiB). The file is uploaded in chunks to the private sandbox blob store. Do not upload paid music into the public repository or assets directory.
4. Confirm the store reveals the $0.99 test button only after a successful upload. Buy using a PayPal sandbox buyer account (not a real payment). Verify receipt page, successful full MP3 download, repeated verification after refresh, invalid and expired link rejection, canceled and pending payments, wrong amount and SKU rejection, and no public direct file URL.
5. Optional production email delivery uses a Resend API key (MUSIC_EMAIL_API_KEY) and verified sender address (MUSIC_EMAIL_FROM). Set these only in production. Email delivery failure does not prevent the immediate download. Confirm sender domain before enabling.
6. After testing, configure the production context separately with live PayPal credentials, PAYPAL_MODE=live, the two distinct secrets, and optional email variables. Merge after the preview works, deploy to londonkoi.org, then upload the original song privately at /music-upload.html using the production upload key. The live purchase button stays hidden until upload. Check availability on the live site and confirm the PayPal account receiving the payment before inviting customers.
7. Preserve the PayPal order ID and receipt for support. Download links expire 48 hours after capture. Payment is verified again on download. Authorization is tied to the initiating browser session during the initial checkout. Email can be used across devices when configured.

## Verification status

Syntax checked for the function and browser scripts. The exact-price/SKU, pending, refunded and incomplete-payment guards passed mocked predicate checks. Netlify preview build, actual sandbox API checkout, actual MP3 transfer and email delivery have not been tested yet. No live checkout or real payment attempted. Keep production unchanged until sandbox verification.

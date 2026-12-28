# Steadlane Android

Native Android app for passengers and drivers. The app uses Kotlin, Jetpack Compose, and Material 3 Expressive with Steadlane’s green and neutral palette. Package name: `now.steadlane.app`. Beta version: `0.1.0-beta.31`.

## Service and account setup

The app connects to the production Cloudflare Worker at `https://steadlane.sapplegater.workers.dev`. It fetches the Supabase project URL and publishable key from the public `/api/config` response. It does not contain a Supabase secret, Google Maps API key, Stripe key, or service credential. Authenticated Worker requests use the signed-in user’s Supabase access token.

Supabase sessions are encrypted at rest with a non-exportable Android Keystore key. Email confirmation and password recovery use browser redirects to the Worker website root. There is no Android app link callback: complete the email confirmation or password change in the browser, return to this app, and sign in. Supabase Auth’s redirect URL allowlist must include `https://steadlane.sapplegater.workers.dev/`; the live allowlist and signed-in native email flows have not been verified from this build environment.

The server remains authoritative for role and permissions. Passenger-only accounts see Customer mode. Driver accounts can switch between Customer and Driver navigation; the switch changes screens only and never changes the authenticated profile or token. The Worker code allows passenger and driver profiles to use customer endpoints, while the pending database migration updates the customer RPC role checks and retains `auth.uid()` ownership filters. That migration has not been applied, and the Worker changes have not been deployed to Production. Production booking, lifecycle, tracking, earnings, support, and Stripe actions remain unavailable while their launch gates are false.

## Ride location and notifications

Driver location sharing starts only from the visible ride screen for an assigned active ride. Android asks for precise location and notification permission, then runs a location foreground service with a persistent notification. Location points are uploaded about every five seconds. The app does not request `ACCESS_BACKGROUND_LOCATION`. Stop sharing removes the location listener, finishes pending uploads, and asks the Worker to clear the last point; a visible warning is shown if the clear cannot be confirmed.

Passenger tracking refreshes while the active ride detail screen is open. The app can show an ongoing ride notification. Android may promote it to a Live Update on eligible devices; the standard ongoing notification remains the fallback. A device’s system policy controls promotion.

Driver fare history is labeled as gross and provisional. The app does not estimate net earnings or payouts.

## Build

Use JDK 17 and Android SDK platform 37.2. The app compiles against API 37.2 because the pinned stable Material 3 and AndroidX dependencies require it. It targets API 36 and supports API 26 and later.

```sh
cd android
./gradlew :app:assembleDebug
./gradlew :app:assembleRelease
```

Debug APK: `app/build/outputs/apk/debug/app-debug.apk`.

Release builds use these environment variables for signing:

- `STEADLANE_RELEASE_STORE_FILE`
- `STEADLANE_RELEASE_STORE_PASSWORD`
- `STEADLANE_RELEASE_KEY_ALIAS`
- `STEADLANE_RELEASE_KEY_PASSWORD`

Set all four values for a signed release, or leave all four unset. With none set, Gradle builds `app/build/outputs/apk/release/app-release-unsigned.apk`. A signing key and passwords must remain outside the repository. Do not publish an unsigned APK as an installable Android build.

The build does not deploy or upload to Google Play. Release signing happens only when all four environment variables are supplied.

# Driver app feature comparison

Reviewed December 31, 2026, against the source at the start of this work and the US Uber and Lyft help pages linked below. Features vary by market, vehicle and eligibility. This is a source review, not a claim of live operational parity. No real driver, device, emergency response, payment or payout was exercised for this audit. Steadlane is operated by one owner-driver who drives every ride, so third-party driver payouts and tax-document parity are not required for the current model.

## Feature matrix

**Implemented** means a source path exists. **Partial** means the source covers only part of the comparable workflow, or depends on external configuration. **No implementation found** means the reviewed code did not reveal an equivalent. Check the current deployment and provider settings independently.

| Driver capability | Steadlane evidence and limitations | Assessment |
| --- | --- | --- |
| Driver enrollment and identity | Driver access applications, owner attestation and profile editing exist in `src/worker.js`, `src/app.js` and `android/app/src/main/java/now/steadlane/app/ui/DriverScreens.kt`. Attestation records off-app checks; it does not perform screening, renew documents or prove insurance. | Partial |
| Go online or offline | Web and Android now provide an explicit toggle through `/api/driver/online`. The driver home renews a five-minute lease. Dispatch checks the lease before assignment. Weekly availability remains separate. Live device and background behavior need verification. | Implemented for solo dispatch |
| Offer and accept | Android `DriverScreens.kt`, web `src/app.js`, and `respondToBooking` in `src/worker.js` show offers and accept/decline. Database `respond_to_booking` in `supabase/migrations/20261228000300_loyalty_rewards.sql` checks eligibility and payment readiness. Solo mode restricts assignment to one driver. | Implemented for solo dispatch |
| Upfront earnings | Offer screens show estimated pay, distance and time. `driverOfferBaseForBooking` in `src/worker.js` and driver offer UI calculate or display pay metrics. Amounts can differ with discounts, fees and actual processing costs. | Implemented |
| Dispatch and queued rides | `src/worker.js` and booking migrations contain dispatch and overlap checks. There is no comparable multi-driver simultaneous matching or configurable automatic next-ride acceptance in solo mode. | Partial |
| Scheduled rides | Pickup windows, assigned reservations and a foreground reservation monitor exist in `DriverScreens.kt` and `android/app/src/main/java/now/steadlane/app/location/DriverReservationMonitorService.kt`. Monitoring requires permissions and is subject to OS and connectivity limits. Weekly rider bookings are separately gated. | Partial |
| Navigation | `android/app/src/main/java/now/steadlane/app/ui/SettingsScreen.kt` and `RideAndSupportScreens.kt` offer installed navigation apps. `android/app/src/main/java/now/steadlane/app/ui/components/RouteMapPanel.kt` displays routes and map controls. No full in-app voice-guided navigation engine was found. | Partial |
| Stops and trip lifecycle | `RideAndSupportScreens.kt`, `src/app.js` and `updateBookingLifecycle` in `src/worker.js` support ride stages, stop details and cancellation. Stop wait timing and extra-time payment have database and Worker paths. Validate interruption, payment failure and recovery on devices. | Implemented with dependencies |
| Live location and ETA | `android/app/src/main/java/now/steadlane/app/location/DriverLocationService.kt` and `src/worker.js` provide ride-scoped tracking and road estimates; web location sharing depends on an open page. Permission denial, background limits and stale fixes remain important. | Partial |
| Offer and ride notifications | Android `android/app/src/main/java/now/steadlane/app/location/SteadlaneMessagingService.kt`, `src/web-push.js`, `src/fcm.js` and `sendBookingPush` in `src/worker.js` implement delivery paths. Provider credentials, permission, battery policy and device delivery need end-to-end checks. | Partial |
| Pickup identity | Riders may choose a six-digit PIN at booking. When selected, the driver must enter it before starting the ride. The Worker and database verify it with a five-attempt lockout. Riders can decline the feature. A recovery process for a forgotten PIN still needs operational review. | Implemented with rider opt-in |
| Trip sharing and emergency help | Ride safety panels and `/api/trip-share` support expiring trip links and an emergency call link. See `RideAndSupportScreens.kt` and `src/worker.js`. No staffed emergency dispatch integration or automated unusual-trip check-in was found. | Partial |
| Safety reporting and support | Support conversations, safety escalation and owner review exist in `src/worker.js` and `src/app.js`. Feature gates and staffing are required; the last runbook records support switches off. No guaranteed round-the-clock incident response is established. | Partial |
| Driver and rider ratings | Riders can rate drivers, and drivers can rate riders after completed rides. Either participant can block future matching with the other. The solo driver and a blocked rider cannot book each other. See the two-way ratings migration, Worker routes and web/Android ride details. | Implemented for solo matching |
| Rider communication | Preset in-ride messages are implemented in `src/worker.js`, `src/app.js` and Android `ui/QuickMessages.kt`. No free-text chat, delivery receipts or message push are recorded in the runbook. | Partial |
| Earnings and payment history | `getDriverEarnings` in `src/worker.js`, Android `DriverScreens.kt`, and web `src/app.js` show fare and fee breakdowns. Displayed take-home can be estimated. Cash commission and provider reconciliation require operational handling. | Implemented for summaries |
| Payouts, cashout and tax | Not needed for the current solo owner-driver model: Steadlane has one driver and every ride is driven by the owner, so there are no third-party driver balances to pay out. Stripe Connect onboarding and status remain in `src/worker.js` for future use only. A displayed earnings summary is not a bank payout. | Not required for solo owner-driver |
| Airport operations | Address search recognizes airports. No airport staging geofences, FIFO queue, terminal instructions or flight arrivals integration was found. Airport permissions require separate review. | No implementation found for queueing |
| Demand and incentives | Rider rewards exist. No driver demand heatmap, surge guidance, driver quests or incentive accounting was found. | No implementation found |
| Driver preferences | Requested drivers and favorites exist for passengers. No driver destination, arrive-by, area, ride-type or rider-rating filters were found. | No implementation found |
| Trip recording and road safety tools | No integrated audio/video recording, hazard reporting, speed alerts or safety coaching was found. These require consent, retention, privacy and market review before development. | No implementation found |
| Driver education and documents | Profile/access attestation exists. No full document upload, expiration, renewal, training and compliance review lifecycle was found. | Partial |
| Accessibility and languages | Android and web have English/Spanish UI and accessible controls. Validate TalkBack, keyboard navigation, contrast, driving distraction and translated server errors with real users. The runbook notes server text is not fully translated. | Partial |

## Comparison sources

- [Uber Driver app overview](https://www.uber.com/us/en/drive/driver-app/) describes online mode, trip offers, home, earnings, inbox, preferences and opportunities.
- [Uber driver basics](https://www.uber.com/us/en/drive/basics/) describes trip formats, ratings and preferences.
- [Uber driver safety](https://www.uber.com/us/en/drive/safety/) describes PIN verification, sharing, emergency assistance and optional recording.
- [Lyft upfront pay](https://help.lyft.com/hc/en-us/driver/articles/8668928544-Upfront-pay) describes offer details, pay and adjustments.
- [Lyft queued rides](https://help.lyft.com/hc/en-us/all/articles/115013080268-How-to-use-pre-matching-for-Lyft-and-Lyft-Shared-rides) describes automatic and manual pre-matching.
- [Lyft scheduled rides](https://help.lyft.com/hc/en-us/all/articles/115012924387-Scheduled-rides-for-drivers) describes reservations, eligibility and reminders.
- [Lyft location filters](https://help.lyft.com/hc/en-us/all/articles/115013081128-Using-location-filters) describes destination, arrival and area filters.
- [Lyft airport queue](https://help.lyft.com/hc/en-us/all/articles/115012922787-How-to-earn-on-Lyft) describes staging, queue position and estimated waits.
- [Lyft driver safety](https://help.lyft.com/hc/en-us/all/articles/115012927647) and [two-way ratings](https://help.lyft.com/hc/en-us/all/articles/115013079948-Driver-and-passenger-rating) describe safety response and rematch controls.
- [Lyft getting paid](https://help.lyft.com/hc/en-us/all/articles/9328619602-Getting-paid) and [tax information](https://help.lyft.com/hc/en-us/driver/articles/115012926967-Taxinformation) describe payout and tax workflows.
- [Lyft navigation](https://help.lyft.com/hc/en-ca/all/articles/115012926147-How-to-navigate-a-ride) and [Ride Finder](https://help.lyft.com/hc/en-us/driver/articles/3202901162-Ride-Finder) describe navigation and matching surfaces.

## Phased implementation

### P0 — Validate the operating model before broad launch

1. Confirm local operating authority, insurance, vehicle and driver screening with qualified operators. Record renewal dates and block expired eligibility. Do not treat owner attestation as automated verification.
2. Define emergency escalation ownership, coverage hours, response targets and incident retention. Verify emergency contact and location sharing behavior with consent. Never promise a staffed emergency service without one.
3. Keep rider-selected PIN verification optional. Verify the server lockout and review a recovery process for a forgotten PIN. Exercise unauthorized, replay and offline cases.
4. Define online/offline availability and dispatch rules, including active rides and reservations. Test background delivery, stale offers, duplicate acceptance and simultaneous requests. Preserve existing solo restrictions until multi-driver rollout is approved.
5. Reconcile live payments, refunds, and disputes with provider records. Verify the operator can recover without duplicate charges or transfers. The owner drives every ride, so third-party driver payouts and tax forms are not needed for the solo model; revisit only if additional drivers are added.

### P1 — Improve driver trust and reliability

1. Two-way ratings and participant blocking are implemented for completed rides. Verify live device behavior and review blocked-pair booking messages. Keep safety reports separate from routine ratings.
2. Test navigation handoff, location permission revocation, loss of service, app termination and recovery on physical devices. Add reliable offer expiry and status reconciliation where needed.
3. Expand reservation reminders and conflict handling. Add driver-facing support and incident workflows with explicit acknowledgement and escalation status.
4. Provide document renewal and training workflows. Test accessibility and Spanish parity throughout. Driver payout statements and bank payout status are not needed while the owner is the only driver.

### P2 — Expand marketplace capabilities

1. After approving multi-driver operations, design queue fairness, expiring offers, manual/automatic next-ride options and dispatch observability. Load-test conflicts and rollback behavior.
2. Add airport staging and FIFO rules only where airport agreements permit. Validate geofences, queue entry/exit and terminal guidance in the field.
3. Add destination/arrival/area preferences, ride-type eligibility and demand guidance using verified supply and demand data. Show uncertainty in predictions.
4. Evaluate incentives, recording and driving feedback with explicit consent, privacy review and accounting controls. Avoid promising parity with market-specific programs.

## Release evidence

Track source tests, deployed configuration, real-device tests and operational sign-off separately. For each phase, verify role isolation, disabled gates, failed providers, retries and rollback. Do not enable payments, dispatch or safety features based on UI presence alone. The current release is designed for a solo driver and is not equivalent to a multi-driver Uber or Lyft marketplace.

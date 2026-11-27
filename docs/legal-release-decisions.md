# Legal policy release decisions (INTERNAL DRAFT)

Last updated: November 26, 2026.

Related: [Privacy Policy](./privacy-policy.md), [Terms of Use](./terms-of-use.md), [EULA](./eula.md), [attributions](./attributions.md), [distribution licensing checklist](./licenses/distribution-release-checklist.md).

This is a decision and evidence register, not binding terms, legal advice, or proof of compliance. No proposal is treated as owner-approved merely because the owner asked to prepare the agreements. Do not publish them, activate a feature relying on unresolved decisions, or assert that controls exist without evidence. Record owner decisions, implementation evidence and counsel review separately. Unknown entity/provider information must not be guessed.

## Owner decisions

Owner policy choices recorded November 26, 2026, for the planned initial release. Approval covers the specified policy choices, not unresolved details, legal clearance or implemented functionality. Engineering and operations must provide release evidence; counsel must review before adoption.

| ID | Decision | Existing proposal or recommendation | Status |
| --- | --- | --- | --- |
| LEG-01 | Contracting entity and privacy controller | SinLess Games under SinLess Industries is the intended contracting entity, software publisher and privacy controller, contingent on completion of registration. Exact legal name, public business mailing address, developer phone if required and privacy/support contacts remain unconfirmed; existing draft contact: sinless.industries@gmail.com. | Owner approved intended entity; registration and contact evidence pending |
| LEG-02 | Age eligibility and mature content | Minimum age 16, or higher where required by law. Mature fictional roleplaying themes permitted with age-appropriate safeguards. Guardian permission where legally required; verify age assurance, youth controls and territorial requirements. | Owner approved; counsel and safeguards pending |
| LEG-03 | AI model training | Separate informed affirmative opt-in before training on personal AI conversations or identifiable User Content. No training by default; withdrawal and provider restrictions must be verified. | Owner approved; provider and operational evidence pending |
| LEG-04 | User content and commercial use | Standard permission includes paid game mastering, monetized streaming and publishing users' own campaigns without a separate commercial-use license. No grant of rights to redistribute proprietary software or restricted third-party material; organizational licensing and provider-specific rights remain to be confirmed. | Owner approved; rights and provider evidence pending |
| LEG-05 | Billing and renewals | Monthly and discounted annual subscriptions. Exact prices, discount, channels, renewals, entitlements, trials, failed payments and disclosures remain open. Existing draft cancellation through purchase channel and paid-term access retained for review. | Owner approved billing periods and annual discount; remaining billing terms pending |
| LEG-06 | Refunds | No refunds except where required by applicable law or the purchasing platform. No discretionary refund window. | Owner approved; counsel and implementation pending |
| LEG-07 | Retention and deletion | Delete eligible account data within 30 days of an eligible deletion request; backups expire within 90 days, subject to legal retention requirements. Individual conversation, log and support retention and privacy-request handling remain to be confirmed. | Owner approved deletion and backup periods; operational evidence pending |
| LEG-08 | Analytics and advertising | Optional analytics disabled until affirmative consent; essential security and operational telemetry separate and enabled subject to necessity and minimization. No sale of personal information or cross-context behavioral advertising. | Owner approved; provider and consent evidence pending |
| LEG-09 | Liability | Aggregate cap is greater of payments in preceding 12 months or USD 100, subject to nonwaivable rights. Exceptions and enforceability require counsel. | Owner approved; counsel pending |
| LEG-10 | Disputes and territory | Idaho law subject to mandatory local protections; good-faith 30-day informal resolution without mandatory arbitration or class-action waiver. Worldwide availability wherever legally permitted, subject to territorial compliance and actual distribution availability. | Owner approved; counsel and regional readiness pending |
| LEG-11 | Distribution and permitted devices | Unlimited supported devices per individual account; no sharing account credentials between individuals. Actual supported platforms, store rules, update and support arrangements remain to be verified. | Owner approved account/device policy; implementation pending |
| LEG-12 | Moderation, complaints and appeals | Permit lawful mature fictional roleplaying themes with age-appropriate safeguards; prohibit unlawful content and real-world harassment; provide reporting, proportionate account suspensions and formal appeals. Operational process and applicable copyright/DMCA procedures remain open. | Owner approved approach; operational and counsel evidence pending |

## Evidence gates before public release

| Area | Evidence required |
| --- | --- |
| Entity and notices | Confirm contracting party/controller, business contact, privacy representative and copyright agent requirements; set effective date only on adoption. |
| Agreement acceptance | Versioned documents, presentation before assent, acceptance records, appropriate reacceptance; keep optional consents separate. |
| Age and safety | Document audience and regions, applicable duties and platform ratings; test age controls and reporting before admitting younger users. |
| Privacy data map | Actual categories, purposes, providers/subprocessors, processing locations, legal bases where applicable, transfer safeguards, security and incident procedures. |
| AI data controls | Verify provider contracts and settings for inference, retention, access, training and deletion. Test minimization and separate consent/withdrawal. |
| Retention and privacy rights | Verify in-app and web account-deletion request paths where applicable; deletion, backup expiry, export, verification, deadlines and appeals. Confirm provider deletion and subscription cancellation guidance. |
| Telemetry | Actual cookie/local-storage inventory, consent gates, redaction, retention and external export. Do not represent Cloudflare or Grafana integrations as active without evidence. |
| Billing | Verify price/renewal disclosures, affirmative purchase authorization, cancellation, refunds, restoration and store requirements before charging users. |
| Content and software licenses | Final source manifest, release notices and dependency licenses; preserve independent open-content rights across agreements. |
| Moderation and copyright | Operational reporting, review, appeals and applicable takedown/counter-notice process, registrations and public contacts. |
| Platform submission | Confirm actual channels, device permissions, current store requirements, privacy disclosures and account deletion mechanisms. |
| Sign-off | Owner decisions recorded, counsel review completed, implementation and notice consistency tested, no unresolved brackets in public copy, legal version and effective date set, approval and release commit recorded. |

## Official review references (checked November 26, 2026)

These are review leads, not a jurisdictional applicability determination or a certification of compliance.

- [FTC COPPA guidance](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions): under-13 privacy obligations may apply depending on audience and knowledge; a stated minimum age alone is insufficient.
- [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) and [account deletion guidance](https://developer.apple.com/go/?id=ar-ad-support): apps supporting account creation must allow account deletion to be initiated in the app.
- [Google Play account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en): applicable account-creation apps need accessible in-app and outside-app deletion request paths.
- [U.S. Copyright Office Section 512 resources](https://www.copyright.gov/512/): assess eligibility and applicable agent, notice/counter-notice and other obligations with counsel rather than assuming safe-harbor protection.

## Decision recording

For each ID, record owner-approved wording and date, applicable release scope, counsel status, responsible implementer, evidence/test references, and affected document versions. Maintain all three agreements together when decisions change. This register is internal and must not be linked from a published user-facing policy.

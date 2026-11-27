# Legal policy release decisions (INTERNAL DRAFT)

Last updated: November 26, 2026.

Related: [Privacy Policy](./privacy-policy.md), [Terms of Use](./terms-of-use.md), [EULA](./eula.md), [attributions](./attributions.md), [distribution licensing checklist](./licenses/distribution-release-checklist.md).

This is a decision and evidence register, not binding terms, legal advice, or proof of compliance. No proposal is treated as owner-approved merely because the owner asked to prepare the agreements. Do not publish them, activate a feature relying on unresolved decisions, or assert that controls exist without evidence. Record owner decisions, implementation evidence and counsel review separately. Unknown entity/provider information must not be guessed.

## Owner decisions

| ID | Decision | Existing proposal or recommendation | Status |
| --- | --- | --- | --- |
| LEG-01 | Contracting entity and privacy controller | SinLess Games is the working brand. Confirm exact registered entity or individual, public business mailing address, developer phone if required, and privacy/support contact. Existing draft contact: sinless.industries@gmail.com. | Pending owner |
| LEG-02 | Age eligibility and mature content | Existing drafts propose age 13 or higher where required, with guardian permission where applicable. Alternative: adults-only initial release until youth controls are ready. Confirm whether minors are eligible, age assurance, age-appropriate content and allowed territories. | Pending owner and counsel |
| LEG-03 | AI model training | Recommend default no training of personal conversations or identifiable User Content by the publisher or providers. If optional training is offered, require separate informed opt-in and withdrawal controls. Third-party content rights and provider terms still apply. | Pending owner and provider verification |
| LEG-04 | User content and commercial use | Existing drafts permit personal, non-commercial app and output use without diminishing independent rights. Decide whether paid game mastering, monetized streams, commercial campaign publishing or organizations are allowed under standard terms or separate permissions. | Pending owner |
| LEG-05 | Billing and renewals | Confirm free/paid launch, billing periods, channels, renewals, entitlements, trial and failed payment handling, and price-change notices. No prices or tiers assumed. | Pending owner |
| LEG-06 | Refunds | Existing proposal: completed purchases normally non-refundable, subject to mandatory rights, store rules and express refund terms. Decide whether to offer additional refund windows. | Pending owner and counsel |
| LEG-07 | Retention and deletion | Existing proposal: active-account data retained for service; eligible deletion targeted within 30 days; backups expire within 90 days; privacy requests targeted within 30 days, subject to law. Decide actual AI history, logs, support retention and individual deletion/export policies. | Pending owner and operational evidence |
| LEG-08 | Analytics and advertising | Recommend optional analytics off until affirmative choice, no sale of personal information and no cross-context behavioral advertising. Separate essential operational/security telemetry. | Pending owner and provider verification |
| LEG-09 | Liability | Existing proposal: aggregate cap is greater of payments in preceding 12 months or USD 100, subject to nonwaivable rights. Confirm exceptions, free-user treatment and consumer protections. | Pending owner and counsel |
| LEG-10 | Disputes and territory | Existing proposal: Idaho law subject to mandatory local protections, 30-day informal resolution, no mandatory arbitration, exclusive venue or class waiver adopted. Confirm initial countries/regions and dispute terms. | Pending owner and counsel |
| LEG-11 | Distribution and permitted devices | Confirm actual stores, platforms, devices, updater, account requirements, limits and support policy. | Pending owner and implementation |
| LEG-12 | Moderation, complaints and appeals | Confirm content policy, reporting process, suspensions and appeals, and copyright/DMCA process if applicable. | Pending owner, counsel and operational evidence |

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

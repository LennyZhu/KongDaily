# KongDaily by Lenny Studio

The app and the static pages read the same bilingual Privacy and Support content from `content/compliance.json`. Lenny provides KongDaily as an individual developer under the Lenny Studio brand. The shared Privacy and Support mailbox is `lenny996@163.com`. The site uses plain HTML and CSS with no runtime scripts, tracking tags, cookies, forms or CDN dependencies.

## Local review

From the repository root, generate the review pages and serve them locally.

```sh
node website/build.cjs
python3 -m http.server 4173 --bind 127.0.0.1 --directory website/dist/review
```

Open `http://127.0.0.1:4173/`. The Traditional Chinese pages are under `/privacy/` and `/support/`. The English pages are under `/en/privacy/` and `/en/support/`. Both photo credits pages, `/credits/explore/` and `/en/credits/explore/`, cite eight photographs. Seven are also available as exact app JPEGs under `/credits/explore/photos/`. The West Kowloon Art Park credit points to the original Unsplash page. The deployment build checks each asset against its individually reviewed publication mode and SHA-256 value. Review pages carry a visible draft label and a `noindex` directive. Keep review builds local or access-controlled.

## Before the first public deployment

```sh
node website/build.cjs --check-release
node website/build.cjs --release
```

1. Review the bilingual policy and the actual hosting and mail settings. The shared policy includes the approved limit of 12 months after a support case is resolved, subject to applicable legal retention obligations. Confirm who can access the mailbox and hosting logs, any forwarding or exports, and the known limits for independently retained provider records. Prepare the manual process. [Support email procedure](../docs/operations/SUPPORT-EMAIL-RETENTION.md)
2. Approve the photo publication matrix for the seven exact JPEGs and the source-only Unsplash credit. Record the two approval references under `approvalReference` and `assetRightsApprovalReference` in `website/release.json`. The photo review for App Store distribution is separate. [Gate A photo evidence](../docs/REL-01C1B4-PRODUCTION-WEBSITE-GATE-A.md)
3. Approve the first public date in Hong Kong time before deploying. Set `publication.effectiveOn` and `publication.updatedOn` to the same approved date in `content/compliance.json`. The app and website share the dates and policy version. After the first publication, keep the original effective date and change Last Updated only when the policy changes. Build from a fresh checkout of the approved revision. Both commands above must pass.
4. After approval, create a dedicated Vercel project in the confirmed scope, with the repository root as its Root Directory and Node.js 22. The project can use the suggested name `kongdaily` if available. Keep Git Integration disconnected for the first release. The project configuration also disables automatic deployments from Git. Use the Other preset, install command `true`, build command `node website/build.cjs --release`, output directory `website/dist/release` and trailing slashes. Protect staging URLs and verify the final production alias works without authentication. Keep Analytics, Speed Insights and script injection disabled. The staged build, artifact check, promotion and rollback commands are in the [Gate A runbook](../docs/REL-01C1B4-PRODUCTION-WEBSITE-GATE-A.md). [Vercel configuration](https://vercel.com/docs/project-configuration/vercel-json) · [Git deployment settings](https://vercel.com/docs/project-configuration/git-configuration) · [Deployment protection](https://vercel.com/docs/deployment-protection)

`origin` and `firstPublicDeploymentAt` may stay `null` before the first public deployment. The first approved build uses relative links and can omit canonical tags. Publish only the release output from that approved revision.

## After the public HTTPS address is assigned

Record the public HTTPS origin without a trailing slash and the actual first public timestamp (`firstPublicDeploymentAt`, ISO 8601 with a time-zone offset or UTC) in `website/release.json`. Use the time the production site became public. A protected preview’s build timestamp may precede that event. From the same content revision, run the following command.

```sh
node website/build.cjs --check-live
```

The checker compares the launch day in Hong Kong with the policy effective date. A mismatch blocks verification. If the site is already public, halt rollout, reconcile the actual date and approve any correction in both app and website before continuing. The checker also verifies the four privacy and support paths, both credits pages, both home pages, language and mail links, same-origin trailing-slash redirects, the stylesheet, seven exact JPEG hashes, a 404 for the West Kowloon Art Park JPEG and a separate missing-path 404. The origin-free first deployment and an otherwise identical version with correct canonical links are both accepted.

Use a signed-out browser to confirm the four policy and support pages work in both languages and that the photos open and download without an account, DRM or tracking scripts. Confirm mailbox delivery separately. Once verified, add the real URLs to the existing app credits and App Store Connect through their separate approval workflows. Verify again if the serving origin changes. [Vercel generated URLs](https://vercel.com/docs/deployments/generated-urls)

## Before App Store submission

Review the release candidate’s aggregated Apple Privacy Report, including the location declaration in `react-native-maps`, and reconcile it with provider data practices before completing App Privacy. Confirm that the final app and applicable store terms respect each bundled photo’s licence, including CC BY 4.0 for Victoria Peak Garden. The public download is independently available after deployment. The signed app, applicable EULA and any technical restrictions still need their own review. [Apple App Privacy guidance](https://developer.apple.com/app-store/app-privacy-details/) · [Apple standard EULA](https://www.apple.com/legal/internet-services/itunes/dev/stdeula/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode.en)

## 1.3.0 / Privacy Policy v1.2 release preparation (REL-02B-FINAL)

The user approved both languages of **Privacy Policy v1.2** on 2026-11-30 HKT. `effectiveOn` remains `2026-11-20`; `updatedOn` is prepared as `2026-11-30` for the planned public website deployment that day. Actual deployment and public verification are **pending**, not recorded as completed. If publication does not occur on that Hong Kong date, reconcile the shared date with the actual public date before building the release app.

`website/release.json` records this new approval and retains the old v1.1 reference separately. Existing date, document, identity, photo and approval checks remain intact. The actual App and release website now render the same approved version, text and dates without review labels. Generate **release**, not review, output for deployment. Do not change the original first-public timestamp or effective date for a policy revision.

The local homepage describes 1.3.0 as **Coming soon / 即將推出**. Keep that wording until the App Store version is actually public; App Review approval alone is insufficient. After public availability, only the feature-status copy needs updating. The policy revision date does not change for a status-only edit unless the policy itself changes. No App Store release date has been assumed.

The verified existing Vercel target is `homeypaw/kongdaily-site`, project `prj_yDBRUuUSfMvkDr6qwLGt55lU352D`, root directory `.`, Node 22.x, build command `node website/build.cjs --release`, output `website/dist/release`, install command `true`. Run from the repository root, not from the output folder. Vercel automatic Git deployment remains disabled.

### User-run Production deployment (not executed by Codex)

```sh
(
set -eu
cd /Users/zhushunli/Desktop/project/KongDaily
export PATH="/Users/zhushunli/.nvm/versions/node/v22.13.0/bin:$PATH"
node website/build.cjs --check-release
node website/build.cjs --release
node website/build.cjs --check-output website/dist/release
node -e 'const p=require("./content/compliance-policy").getPolicyPublication(); const d=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Hong_Kong",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()); if(!p||p.updatedOn!==d) { console.error("STOP: reconcile the policy date with the actual Hong Kong publication date"); process.exit(1); } console.log("Planned policy publication date:",d);'
npx --yes vercel@65.14.0 project inspect --non-interactive --scope homeypaw
npx --yes vercel@65.14.0 deploy --prod --project prj_yDBRUuUSfMvkDr6qwLGt55lU352D --scope homeypaw
)
```

Use the reviewed CLI version above or the already installed exact same version. Its flags were checked locally. Confirm project inspection resolves the same owner/project before running the final command. Log in through the normal Vercel flow if needed; do not paste tokens or choose a new project. This is a source deployment and Vercel runs the configured website build. Do not add `--prebuilt` to this command or publish the repository itself as a static folder. Copy the complete parenthesized block so its subshell stops on any failure; do not run only the last line after a failed date or project check.

After the user deploys, record the real public time in Hong Kong (including any midnight crossover) and run:

```sh
(
set -eu
cd /Users/zhushunli/Desktop/project/KongDaily
export PATH="/Users/zhushunli/.nvm/versions/node/v22.13.0/bin:$PATH"
node website/build.cjs --check-live
)
```

This verifies exact public content, both languages, routes, assets and redirects; it is not an independent record of when the revision first became public. Confirm the actual public day matches `updatedOn`. Inspect `/privacy/`, `/en/privacy/`, `/support/`, `/en/support/` and both homepages in a signed-out browser. Version must be v1.2, effective date 2026-11-20, updated date the actual public day, with HKKF disclosures, no review labels, and Coming soon still shown for 1.3.0. If a deployment crosses dates or checks fail, do not create the iOS release build until the shared date/content and live site are reconciled and verified again.

Prepared App Store text remains in `content/app-store-1.3.0.json` and is not automatically uploaded. Names, subtitles and keywords retain the RG-02 baseline. Promotional Text can affect the live product page independently, so do not announce 1.3.0 availability there before public release. Use real screenshots and keep scheduled departures distinct from vessel arrivals.

Run `node --test scripts/test-compliance.cjs scripts/test-release-1.3.0-copy.cjs` for actual approved App/website consistency, missing-input rejection, Coming soon and metadata tests. Website live verification and Git submission remain user actions; no deployment was performed by this preparation step.

## Bus timetable channel for 1.6.0

Release output includes two public static JSON files under `/bus/v1/`. The manifest carries a revision date, network fingerprints, size, record counts and SHA-256. The payload contains TD calendars, service flags, exact route keys and departures. The checked-in app snapshot is the compatibility baseline. Keep that baseline fixed for v1 updates. Only departures matching the original operator, stop signature and TD direction may be replaced. Changed mappings need a reviewed app release. A loss of more than 10% of either original coverage count blocks publication.

For a data-only update, use matching TD route and visit XML, the English GTFS zip and its official cut-off CSV. Keep the reviewed operator catalogues in the compiler input directory. Generate the new pack in a dedicated staging checkout. Never change dates to force an update. Use a later official date than both the app seed and last production release.

```sh
export KONGDAILY_BUS_TIMETABLE_INPUT=website/approved-bus-input.json
python3 scripts/build-bus-timetables.py --td "$cache_dir" --gtfs "$cache_dir/gtfs.zip" --date "$cache_dir/gtfs-date.csv" --output "$KONGDAILY_BUS_TIMETABLE_INPUT"
node website/build.cjs --check-release
node website/build.cjs --release
node website/build.cjs --check-output website/dist/release
```

Review coverage, dates, official credits and sample service changes before authorizing production. For a Vercel source build, include the approved input in the staging source and supply the same relative path as a build environment variable. Keep the latest approved input for subsequent site releases. Omitting it publishes the app seed. The input itself is outside the public output. After an authorized deployment run `node website/build.cjs --check-live` with the same input to compare both JSON responses byte for byte alongside the bilingual pages. The website does not fetch or republish raw GTFS automatically.

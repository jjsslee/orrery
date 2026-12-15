**English** · [한국어](README.ko.md)

<p align="center">
  <img src="scripts/icon/orrery-app-1024.png" width="88" alt="Orrery">
</p>

<h1 align="center">Orrery</h1>

<p align="center"><strong>See how your AWS resources fit together.</strong></p>
<p align="center">An AWS resource map for your desktop. Explore relationships, inspect health, and compare CloudWatch metrics using your own AWS profile.</p>

<p align="center">
  <a href="https://github.com/jjsslee/orrery/releases/latest">Download</a> ·
  <a href="#your-first-map">Get started</a> ·
  <a href="https://github.com/jjsslee/orrery/issues">Report an issue</a> ·
  <a href="docs/README.md">Documentation</a>
</p>

![Orrery topology view with fictional demonstration resources](docs/images/topology.png)

*Full map with fictional demo resources. Choose English or 한국어 from the language selector in the top bar. Your choice is saved on this device.*

The app, its desktop menus, and update prompts support **English and Korean**. Switching languages keeps your current view, filters, and selected resources. AWS resource names, tags, and original AWS messages remain as provided.

## From inventory to understanding

AWS resources rarely tell the whole story on their own. Orrery brings their placement, connections, and observations into one view so you can find a resource and follow its context.

| What you want to know | What Orrery provides |
|---|---|
| Where does this resource belong? | A map of VPCs, subnets, regional services, and their relationships |
| What is connected to it? | Upstream/downstream links, configuration references, tags, and resource details |
| Which security settings might be missing? | WAF associations and policies, potential gaps with evidence, items for review, and unknowns |
| What changed or needs attention? | Observed state, mapped alarms, and configuration relationship history |
| How are related resources behaving? | CloudWatch charts for up to eight selected resources on a shared time range |
| What might be worth reviewing? | Cleanup candidates such as unattached EBS volumes, with evidence and uncertainty |

**Read-only by design.** Orrery does not create, modify, or delete AWS resources. Cleanup views help you review candidates; they do not remove them.

## Download

Choose the ZIP for your computer from the [latest release](https://github.com/jjsslee/orrery/releases/latest).

| Platform | Download |
|---|---|
| macOS · Apple Silicon | [Orrery-macos-arm64.zip](https://github.com/jjsslee/orrery/releases/latest/download/Orrery-macos-arm64.zip) |
| macOS · Intel | [Orrery-macos-x64.zip](https://github.com/jjsslee/orrery/releases/latest/download/Orrery-macos-x64.zip) |
| Windows · x64 | [Orrery-windows-x64.zip](https://github.com/jjsslee/orrery/releases/latest/download/Orrery-windows-x64.zip) |

**Mac:** extract the ZIP, move `Orrery.app` to Applications, then open it. **Windows:** extract the entire ZIP and open `Orrery/Orrery.exe`; keep its accompanying files together.

These builds do not use Apple Developer ID/notarization or Windows publisher signing, so your OS may show a security warning. On Mac, review [Apple's opening guidance](https://support.apple.com/en-gb/102445). Organization security policies may prevent the app from running.

## Your first map

1. **Have an AWS profile ready.** Use an existing local profile with the read permissions you intend to grant. For IAM Identity Center/SSO, set up and sign in through [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sso.html). Console sign-in profiles created with `aws login` also work.
2. **Open Orrery and choose a profile and region.** If there are no profiles, the app guides you through setup. SSO profiles can sign in using **브라우저에서 로그인** (“Sign in in browser”).
3. **Find a resource.** Search by name, narrow by type/status/tag, then select a node to inspect its details and connections.
4. **Follow the question.** Use **모니터링** (“Monitoring”) to select resources, compare supported metrics, and inspect their mapped alarms.

Topology starts in **Paths**. Switch to **Isometric** for placement along the same path or **Full map** for the original relationship view. In **Security**, select **Potential gap** under **WAF associations** to see entry points that may need a Web ACL. Choose **WAF policy** to inspect and search rules. Incomplete reads are marked separately.

No Orrery account or hosted backend is required. AWS credentials are resolved on your computer and used to authenticate directly to AWS. Resource metadata and settings are cached locally; see [security and privacy](docs/security.md).

## Keep related signals together

![Orrery monitoring workspace with fictional CloudWatch data](docs/images/monitoring.png)

*Select resources, compare trends, and keep alarm context nearby. All values in this screenshot are synthetic demonstration data.*

Monitoring starts with the resources you choose. Compare supported service metrics over a common time range, inspect missing or partial results, and save a selection for later. Optional automatic refresh runs while the monitoring view is visible.

**AWS charges can apply to metric queries even though they are read-only.** Review the selected resources and time range before querying. Orrery's request limits do not guarantee an AWS cost ceiling.

## Updates without reinstalling every time

Starting with **v0.11.1**, Orrery checks for newer stable releases while it is open. Choose **Update** to download, verify, replace, and restart the app, or **Later** to keep using the current version. The **Update → Check for updates…** menu checks immediately; on Windows, press `Alt` to show the menu.

If the new app does not start successfully, Orrery attempts to restore the previous version. A writable installation location is required, and OS security policies can block an update or recovery. **Versions through v0.11.0 need one manual installation of v0.11.1 or later.** Their updater can fail with `Invalid package …/app.asar`. Quit Orrery, extract the latest ZIP, and replace the entire app (macOS) or Orrery folder (Windows). Keep your user data and AWS configuration folders.

## Know the boundaries

- Work with one selected account and region at a time. Service coverage and alarm mapping are bounded; this is not an all-services AWS inventory or a 24/7 incident service.
- Relationships describe collected configuration, not proof that traffic is flowing, access is allowed, or one resource caused another's failure.
- Missing permissions, incomplete collection, and missing metric data remain distinct from a healthy or unused resource.
- Each configuration scan stops at 3,000 SDK commands or 5 minutes, whichever comes first, and shows the results collected so far. The command count excludes internal SDK retries and alarm lookups.
- Cached infrastructure metadata is stored locally in plaintext. Protect your device and use an appropriately scoped AWS profile.
- Native Windows update/recovery and real release-to-release upgrades still need real-device validation. See each [release's notes](https://github.com/jjsslee/orrery/releases) for its tested scope.

## Questions or feedback?

Open an [issue](https://github.com/jjsslee/orrery/issues) with your app version, OS/CPU, expected behavior, and a sanitized example. Please leave out credentials, account inventories, and private infrastructure details.

[Detailed guides and project documentation](docs/README.md) · [Release history](https://github.com/jjsslee/orrery/releases)

### CodePipeline deployment status

Open **CodePipeline → Add pipelines** to monitor multiple pipelines as stage flows. Select a row name to inspect actions, AWS failure messages and execution history on the right. Name/tag search and status filters only affect visible rows. The × button removes a pipeline from your board, never from AWS.

Click a pending approval node in the board or inspector to open its pipeline in AWS Console. Check the account in your browser's AWS session before approving there. Orrery does not submit approvals itself.

Search matches names, tag keys, values and `key=value` case-insensitively by substring (e.g. `Environment=prod`). In **Add pipelines**, **Select all** and **Deselect all** apply to all search results while preserving selections outside the search. All catalog pages load automatically before bulk selection is enabled. A failed catalog page disables bulk selection so partial results cannot be mistaken for the full list.

Tags load on screen entry and **Refresh list and tags**, independently of execution polling. The `codepipeline:ListTagsForResource` permission is required. Tag failures are shown per pipeline with a warning about incomplete tag search; name-based selection remains available. Tags are not stored in localStorage.

Selections are saved automatically in browser localStorage, separately by profile, account and region, and restored on reload or restart. They do not sync across devices. Storage failures are shown explicitly. Deleted or inaccessible pipelines stay selected with a read error until removed manually.

While visible, the board checks every 15 seconds when executions are running/stopping, otherwise every 60 seconds to discover new runs. Up to three pipelines are queried concurrently; one failure does not block other rows. Leaving the screen or changing scope cancels old requests. Historical selection in the inspector never replaces the latest execution on the board. Use **Follow latest execution** to return. History loads in pages of 20.

Stage names and counts come from the execution’s pipeline version. Approval waits require an AWS Approval action. The board uses the latest attempt per action; the inspector preserves retry history. Missing or incomplete actions never imply stage success. CodeBuild logs are not fetched. No mutations, retries or approvals are offered.

Required CodePipeline permissions: `ListPipelines`, `ListPipelineExecutions`, `GetPipelineExecution`, `GetPipeline`, `ListActionExecutions`, `ListTagsForResource`. Unavailable pipeline versions or action histories exceeding 20 pages surface as errors.

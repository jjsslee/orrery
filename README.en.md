[한국어](README.md) · **English**

<p align="center">
  <img src="scripts/icon/orrery-app-1024.png" width="64" alt="Orrery">
</p>

<h1 align="center">Orrery</h1>

<p align="center">A <strong>read-only desktop app</strong> for exploring AWS resource connections, security settings, and CloudWatch metrics with your own AWS profile.</p>

## Download

**[Latest release](https://github.com/jjsslee/orrery/releases/latest)** · [Mac setup](#install-on-macos) · [Windows setup](#install-on-windows) · [Connect to AWS](#your-first-map)

| Computer | Latest download |
|---|---|
| Mac · Apple chip (M1, M2, etc.) | **[Apple silicon ZIP](https://github.com/jjsslee/orrery/releases/latest/download/Orrery-macos-arm64.zip)** |
| Mac · Intel processor | **[Intel Mac ZIP](https://github.com/jjsslee/orrery/releases/latest/download/Orrery-macos-x64.zip)** |
| Windows · x64 PC | **[Windows ZIP](https://github.com/jjsslee/orrery/releases/latest/download/Orrery-windows-x64.zip)** |

- **Mac** — Open **Apple menu → About This Mac**. Choose Apple silicon if you see an Apple **Chip**, or Intel if **Processor** lists Intel.
- **Windows** — Go to **Settings → System → About** and check for “x64-based processor” under **System type**.

> **You may see a security warning on first launch.** Continue only if you downloaded the official file from a link above and trust its source. Stop if your system detects malware or reports a damaged file. If your organization blocks the app, contact IT.

### Install on macOS

1. Double-click the ZIP to extract it. If you already see `Orrery.app`, continue to the next step.
2. In Finder, drag `Orrery.app` to **Applications**, then double-click **Orrery** there.

#### If macOS cannot verify the developer or check the app for malware

Orrery ships without an Apple Developer ID signature or notarization. You do not need a paid Apple developer account to install it.

1. Dismiss the warning and open **Apple menu → System Settings → Privacy & Security**.
2. Scroll to **Security** and click **Open Anyway** next to Orrery.
3. Authenticate with your password or Touch ID if prompted, then choose **Open**.

**Open Anyway** appears for about an hour after you try to open the app. If that time has passed, open Orrery from Applications again. [Apple’s guide to opening apps](https://support.apple.com/en-us/guide/mac-help/mh40616/mac)

### Install on Windows

1. Right-click the downloaded ZIP and choose **Extract All**.
2. Open the extracted **Orrery** folder and double-click `Orrery.exe`. If you move the app, move the entire folder so the executable can find its supporting files.

#### If SmartScreen says “Windows protected your PC”

The Windows build has no publisher signature, so SmartScreen may warn you on first launch.

1. Select **More info** and check that the app is `Orrery.exe`.
2. If you trust the file and obtained it from the official release, choose **Run anyway**. If the button is unavailable, stop and leave your security settings enabled.

[Microsoft’s SmartScreen guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)

## Your first map

1. **Have an AWS profile ready.** Use an existing local profile with the read permissions you intend to grant. For IAM Identity Center/SSO, set up and sign in through [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sso.html). Console sign-in profiles created with `aws login` also work.
2. **Open Orrery and choose a profile and region.** If there are no profiles, the app guides you through setup. SSO profiles can sign in using **브라우저에서 로그인** (“Sign in in browser”).
3. **Find a resource.** Search by name, filter by type, status, tag, network zone or external access, then select a node to inspect its details and connections.
4. **Follow the question.** Use **모니터링** (“Monitoring”) to select resources, compare supported metrics, and inspect their mapped alarms.

A tour opens once on your first connected screen. Choose **Skip all tours** or press Esc to close it. Select **Tour** (the question mark at the top) on any tab to see its walkthrough.

No Orrery account or hosted backend is required. AWS credentials are resolved on your computer and used to authenticate directly to AWS. Resource metadata and settings are cached locally; see [security and privacy](docs/security.md).

## Explore all resources in 2D and 3D

Open **Resource map** in **Topology** to group all collected resources by service, VPC or environment. Choose a group and a resource type, then select a resource in the left panel to see its direct connections and details. Switching between **2D** and **3D** preserves your selection, pan and zoom.

**Infer services** checks up to two hops for resources without a `Service` tag. It assigns a service only when the supported connections identify a single candidate. Choose **Show evidence** in the left panel to inspect those links. AWS tags stay unchanged.

## Find internal resources behind public entry points

In the **Topology** sidebar, set **Network zone** to **Internal** and **External access** to **Indirect**. Select a matching resource to see the evidence and an example path in the inspector.

![Isometric view of a sample CloudFront distribution, internet-facing load balancer, internal ECS service and RDS database](docs/images/network-path.en.png)

*In this example, a load balancer forwards requests to an ECS service through a target group. The dashed configuration reference to RDS does not extend the external request path.*

| Filter | How to read it |
|---|---|
| Network zone | Internal, External or Mixed, based on subnet routes to an internet gateway or service endpoint settings. |
| External access | Direct, Indirect, Direct + indirect, or Private only for an explicitly private endpoint. |
| Unconfirmed and N/A | Unconfirmed means there is insufficient evidence. N/A means the classification does not apply. |

**The badges describe configuration. They cannot verify actual reachability.** Combine both filters in Paths, Isometric, Full map and Resources. After upgrading, choose **Rediscover** to refresh IP family routes and configured subnets. No additional AWS permissions are required. [Classification details in Korean](docs/usage.ko.md#망-구분과-외부-접근-경로)

## December 15, 2026 updates

- **Topology** starts in **Paths**. Pick a starting resource and a branch, switch to **Isometric** to see VPC, regional and global placement, or open **Full map**. Drag empty space to pan and use the wheel or pinch to zoom. Choose **Fit all** to see the whole path or **Return to start** to go back to the first resource. In **Full map**, focus a node and press Enter or Space to open its details. Press Esc to return.
- **Topology** and **Resources** search the same names, IDs, ARNs, properties and tags. **Query all metrics** covers all supported resources in the current configuration, regardless of filters. Review the resource and metric counts next to the button before starting. CloudWatch charges may apply.
- In **IAM · KMS**, role trust policies show full principal ARNs, a total count, and the first two entries. Expand the list to see the rest. Choose **Rediscover** if the cached snapshot contains only an older summary.
- **Security** distinguishes potential WAF gaps, items for review and incomplete reads. Search Web ACL rules under **WAF policy**. Review the evidence in **Security settings** or resource details, search by domain, open a URL in the browser or select **Show on map**. REST API links include the deployment stage.
- **Data** shows the number of unencrypted disks and their volume names, sizes, device names and IDs. Search by name or ID. If an older snapshot only shows IDs, select **Rediscover**.
- Full configuration scans, including relationship rechecks in Monitoring, now stop at 3,000 SDK commands or 5 minutes, whichever comes first. Partial results remain available with collection warnings.
- All six tabs offer a guided **Tour** in English and Korean. The main README now opens in Korean and includes separate first-launch instructions for [macOS](#install-on-macos) and [Windows](#install-on-windows).
- **v0.17.0** adds network zone and external access badges, filter combinations and supporting evidence.

![Orrery topology view with fictional demonstration resources](docs/images/topology.png)

*Full map with fictional demo resources. Choose English or 한국어 from the language selector in the top bar. Your choice is saved on this device.*

The app, its desktop menus, and update prompts support **English and Korean**. Switching languages keeps your current view, filters, and selected resources. AWS resource names, tags, and original AWS messages remain as provided.

## From inventory to understanding

AWS resources rarely tell the whole story on their own. Orrery brings their placement, connections, and observations into one view so you can find a resource and follow its context.

| What you want to know | What Orrery provides |
|---|---|
| Where does this resource belong? | A map of VPCs, subnets, regional services, and their relationships |
| Which internal resources have public entry points upstream? | Network zone and external access badges, filters and an example path |
| What is connected to it? | Upstream/downstream links, configuration references, tags, and resource details |
| Which security settings might be missing? | WAF associations and policies, potential gaps with evidence, items for review, and unknowns |
| What changed or needs attention? | Observed state, mapped alarms, and configuration relationship history |
| How are related resources behaving? | CloudWatch charts for up to eight selected resources on a shared time range |
| What might be worth reviewing? | Cleanup candidates such as unattached EBS volumes, with evidence and uncertainty |

**Read-only by design.** Orrery does not create, modify, or delete AWS resources. Cleanup views help you review candidates; they do not remove them.

## Keep related signals together

![Orrery monitoring workspace with fictional CloudWatch data](docs/images/monitoring.png)

*Select resources, compare trends, and keep alarm context nearby. All values in this screenshot are synthetic demonstration data.*

Monitoring starts with the resources you choose. In narrow windows, add a resource and select **Chart view**. Compare supported service metrics over a common time range, inspect missing or partial results, and save a selection for later. Optional automatic refresh runs while the monitoring view is visible.

Selecting the same range keeps the chart. Choose **Refresh** to fetch new values. The map and Monitoring match alarms by metric region, namespace, and the full set of dimensions. ALB and ECS cluster cards list **Child resource alarms** separately.

**AWS charges can apply to metric queries even though they are read-only.** Review the selected resources and time range before querying. Orrery's request limits do not guarantee an AWS cost ceiling.

## Updates without reinstalling every time

Starting with **v0.11.1**, Orrery checks for newer stable releases while it is open. Choose **Update** to download, verify, replace, and restart the app, or **Later** to keep using the current version. The **Update → Check for updates…** menu checks immediately; on Windows, press `Alt` to show the menu.

If the new app does not start successfully, Orrery attempts to restore the previous version. A writable installation location is required, and OS security policies can block an update or recovery. **Versions through v0.11.0 need one manual installation of v0.11.1 or later.** Their updater can fail with `Invalid package …/app.asar`. Quit Orrery, extract the latest ZIP, and replace the entire app (macOS) or Orrery folder (Windows). Keep your user data and AWS configuration folders.

## Know the boundaries

- Work with one selected account and region at a time. Service coverage and alarm mapping are bounded; this is not an all-services AWS inventory or a 24/7 incident service.
- Relationships describe collected configuration, not proof that traffic is flowing, access is allowed, or one resource caused another's failure.
- Missing permissions, incomplete collection, and missing metric data remain distinct from a healthy or unused resource.
- When a later EC2, VPC, Lambda, or RDS page fails, earlier results remain visible. Missing EC2 status checks appear as unverified. Restarted instances leave the stopped candidate list.
- Live refresh skips manual scans in progress. History distinguishes failed lookups from relationship changes and tracks domain changes under the same CloudFront origin ID.
- Each configuration scan stops at 3,000 SDK commands or 5 minutes, whichever comes first, and shows the results collected so far. The command count excludes internal SDK retries and alarm lookups.
- Cached infrastructure metadata is stored locally in plaintext. Protect your device and use an appropriately scoped AWS profile.
- Native Windows update and recovery and Intel Mac replacement and restart still need real-device validation. See each [release's notes](https://github.com/jjsslee/orrery/releases) for its tested scope.

## Questions or feedback?

Open an [issue](https://github.com/jjsslee/orrery/issues) with your app version, OS/CPU, expected behavior, and a sanitized example. Please leave out credentials, account inventories, and private infrastructure details.

[Detailed guides and project documentation](docs/README.md) · [Release history](https://github.com/jjsslee/orrery/releases)

### CodePipeline deployment status

If account verification fails, follow the sign-in instructions and select **Reconnect**. Reconnecting to the same profile preserves your selected region. A change in credential source, account, or region clears the previous view's data while Orrery verifies the new connection.

Open **CodePipeline → Add pipelines** to monitor multiple pipelines as stage flows. Select a row name to inspect actions, AWS failure messages and execution history on the right. Name/tag search and status filters only affect visible rows. The × button removes a pipeline from your board, never from AWS.

Click a pending approval node in the board or inspector to open its pipeline in AWS Console. Check the account in your browser's AWS session before approving there. Orrery does not submit approvals itself.

Search matches names, tag keys, values and `key=value` case-insensitively by substring (e.g. `Environment=prod`). In **Add pipelines**, **Select all** and **Deselect all** apply to all search results while preserving selections outside the search. All catalog pages load automatically before bulk selection is enabled. A failed catalog page disables bulk selection so partial results cannot be mistaken for the full list.

Tags load on screen entry and **Refresh list and tags**, independently of execution polling. The `codepipeline:ListTagsForResource` permission is required. Tag failures are shown per pipeline with a warning about incomplete tag search; name-based selection remains available. Tags are not stored in localStorage.

Selections are saved automatically in browser localStorage, separately by profile, account and region, and restored on reload or restart. They do not sync across devices. Storage failures are shown explicitly. Deleted or inaccessible pipelines stay selected with a read error until removed manually.

While visible, the board checks every 15 seconds when executions are running/stopping, otherwise every 60 seconds to discover new runs. Each poll checks execution history and reuses details only for unchanged completed runs. Manual refresh also fetches their details. Up to three pipelines are queried concurrently. One failure does not block other rows. Leaving the screen or changing scope cancels old requests. Historical selection in the inspector never replaces the latest execution on the board. Use **Follow latest execution** to return. History loads in pages of 20.

Stage names and counts come from the execution’s pipeline version. Approval waits require an AWS Approval action. The board uses the latest attempt per action; the inspector preserves retry history. Missing or incomplete actions never imply stage success. CodeBuild logs are not fetched. No mutations, retries or approvals are offered.

Required CodePipeline permissions: `ListPipelines`, `ListPipelineExecutions`, `GetPipelineExecution`, `GetPipeline`, `ListActionExecutions`, `ListTagsForResource`. Unavailable pipeline versions or action histories exceeding 20 pages surface as errors.

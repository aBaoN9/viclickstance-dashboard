<p align="center">
  <img src="docs/assets/screenshots/dashboard.png" alt="Screenshot of the ViClickStance website dashboard showing overview cards, workflow progress, source and category distributions, and image quality. The account name is redacted and displayed metrics are demo values from an earlier interface test." width="100%" />
</p>

<h1 align="center">ViClickStance</h1>
<p align="center"><strong>From Vietnamese news articles to a quality-controlled research dataset.</strong></p>
<p align="center">A role-based workspace for multimodal data collection, processing, annotation, and quality control.</p>

<p align="center">
  <a href="#the-product">Overview</a> &middot;
  <a href="#website-screenshots">Screenshots</a> &middot;
  <a href="#core-capabilities">Features</a> &middot;
  <a href="#the-workflow">Workflow</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="docs/product.md">Product walkthrough</a>
</p>

---

## The Product

Building a research dataset involves more than collecting articles. Teams need to coordinate assignments, preserve source material, apply consistent labels, resolve disagreements, and decide which records are ready to publish.

**ViClickStance brings that workflow into one application.** It supports the construction of a Vietnamese multimodal dataset for studying clickbait headlines and fine-grained linguistic strategies, keeping headlines, article context, images, annotation evidence, and review decisions connected.

**Vietnamese:** Nền tảng quản lý quy trình xây dựng bộ dữ liệu đa phương thức tiếng Việt, từ thu thập bài báo đến xử lý, gán nhãn, kiểm soát chất lượng và xuất dữ liệu.

> These are saved screenshots of the running website, not generated UI illustrations. The dashboard contains demo metrics from an earlier interface-test session; the other views were captured during workflow testing. Account details and selected internal identifiers are redacted. Visible values are not current production metrics or verified research results.

## Website Screenshots

### Dashboard

The screenshot at the top shows the dashboard: overview cards, progress across workflow stages, label distributions, source and category breakdowns, and image-quality indicators.

### Processing and schema validation

![ViClickStance website screenshot showing processing steps, schema checks, and read-only source fields. Account details and internal identifiers are redacted.](docs/assets/screenshots/processing-schema.png)

The processing workspace combines step-by-step navigation, required-field checks, and read-only source fields.

### Batch management

![ViClickStance website screenshot showing processing batches, sub-batch counts, workload filters, and progress. Account and assignment details are redacted.](docs/assets/screenshots/processing-batches.png)

Processors can inspect batch workload and filter work by state before opening a sample.

### Annotation with evidence

![ViClickStance website screenshot showing the annotation workspace, clickbait and confidence selectors, linguistic strategy labels, evidence fields, and draft and submission controls. Account details and the sample identifier are redacted.](docs/assets/screenshots/annotation-workspace.png)

The annotation workspace combines the headline, label and confidence controls, linguistic strategies, and evidence fields in one view. This capture shows a workflow-test sample, not a released dataset record.

See [screenshot provenance and privacy notes](docs/assets/screenshots/README.md) for capture and redaction details.

## Core Capabilities

| Capability | What it enables |
| --- | --- |
| **Project overview** | Follow progress across collection, processing, annotation, and review instead of treating assigned targets as completed work. |
| **Role-based workspaces** | Give managers, team leads, collectors, processors, annotators, and QC reviewers access to their relevant workspaces. |
| **Collection and handoff** | Collect article text, source metadata, images, and crawl records; hand batches over to processing. |
| **Data processing** | Validate structured records, review duplicates and image quality, and prepare eligible samples for annotation. |
| **Evidence-based annotation** | Work through assigned samples, save drafts, submit labels, and record supporting text spans. |
| **Quality control and adjudication** | Review annotation agreement, identify conflicts, and record final decisions before dataset inclusion. |
| **Dataset versioning and export** | Materialize eligible records into a versioned dataset and export the resulting CSV with associated artifacts. |
| **Traceable storage** | Connect application records in Supabase with source files and research artifacts in Google Drive. |

## The Workflow

![ViClickStance workflow: assign batches, collect source material, process and validate, annotate with evidence, review and adjudicate, then version and export. Integrated tool logos include Next.js, React, Supabase, Google Drive, DeepSeek, Google Sheets, TypeScript, Tailwind CSS, and Vercel.](docs/assets/diagrams/dataset-workflow.svg)

Follow the numbered arrows: **Assign → Collect → Process → Annotate → Review and adjudicate → Export**.

Supabase tracks structured records and workflow state; Google Drive stores source files and artifacts. DeepSeek extraction is optional, and Google Sheets is used for report workbooks. Next.js, React, TypeScript, and Tailwind CSS form the application, with Vercel deployment configuration.

Each stage has a specific responsibility. Raw material remains separate from processed records, annotation submissions remain reviewable, and final dataset inclusion depends on quality checks rather than a progress counter.

Read the [product walkthrough](docs/product.md) for a closer look at the workspaces and handoffs.

[Diagram notes and logo credits](docs/assets/diagrams/README.md)

## Architecture

```text
Role-based workspace
Next.js App Router + React + TypeScript
                  |
                  v
Server-side API routes
Session checks / role checks / validation / workflow rules
          |                         |
          v                         v
Supabase                      Google Drive
Authentication                Source HTML and images
PostgreSQL records            Batch files and exports
Runtime storage               Research artifacts
```

The application uses server-side routes for data operations and external integrations. Supabase holds structured workflow state, while Google Drive stores source material and exported artifacts. An optional DeepSeek integration assists collection-time extraction; it is not a substitute for human annotation or QC.

### Technology

| Layer | Stack |
| --- | --- |
| Application | Next.js App Router, React, TypeScript |
| Interface | Tailwind CSS, Lucide icons, Recharts |
| Forms and validation | React Hook Form, Zod |
| Backend and authentication | Supabase Auth, PostgreSQL, Supabase Storage |
| File integration | Google Drive, Google Sheets |
| Optional extraction | DeepSeek API |
| Deployment configuration | Vercel |

## Engineering Highlights

- **Workflow-aware access:** separate role-specific workspaces and server-side authorization checks.
- **Reviewable decisions:** keep annotation evidence, conflict resolution, and final eligibility connected to the sample lifecycle.
- **Separation of concerns:** distinguish immutable source material, processed samples, annotation state, and final dataset versions.
- **External synchronization:** track Drive jobs and retries separately from annotation submission.
- **Versioned output:** export reviewed records without presenting project targets as measured results.

## Explore Further

- [Product walkthrough](docs/product.md) — user journeys, workspace responsibilities, and dataset boundaries.
- [Data architecture](docs/data-foundation.md) — storage layers and structured entities.
- [Local development](docs/development.md) — setup and validation using your own infrastructure.

<details>
<summary>Technical documentation</summary>

This repository includes the application source and database migrations. Running it requires your own configured services; opening the README does not provide access to an operational workspace or the research dataset.

- [Development setup](docs/development.md)
- [Integration operations](docs/operations.md)

</details>

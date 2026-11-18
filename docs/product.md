# ViClickStance Product Walkthrough

## Purpose

ViClickStance coordinates the construction of a Vietnamese multimodal dataset for studying clickbait headlines and fine-grained linguistic strategies. The product connects article collection, processing, annotation, review, and dataset export in a role-based workspace.

This page describes the application, not an open release of the research dataset. The README uses saved screenshots of the running website captured during workflow testing. Account details and selected internal identifiers are redacted. Visible counts and sample values describe those captures, not current production status or completed research results.

## A Sample's Journey

### 1. Assign the work

A project manager assigns batches and follows progress across teams. Collectors, processors, annotators, and QC reviewers work within the sections relevant to their role. Team leads have a broader coordination view without automatically receiving every management capability.

### 2. Preserve the source

Collectors capture article metadata, headlines, article context, and image information. Crawl records and stored source files retain context for downstream checks. Batch handoff connects collection work with the processing queue.

### 3. Prepare a usable sample

Processors review structured fields, duplicate status, and image quality. The workflow separates raw articles from processed samples so that cleaning does not replace the original source material. Samples that need correction can return to collection rather than silently passing downstream.

### 4. Annotate with evidence

Annotators work from assignments, save drafts, and submit labels with supporting evidence spans and notes. Submissions provide reviewable decisions rather than just a single overwritten label.

### 5. Resolve disagreement

QC reviewers examine sample quality and annotation agreement. Conflicting labels can be adjudicated, with the final decision recorded separately. Samples with unresolved conflicts or incomplete review do not qualify merely because someone has submitted a label.

### 6. Produce a versioned output

The final export workflow selects eligible records, materializes a dataset version, and creates CSV output. Exported fields connect source metadata and image references with final labels, strategy indicators, and annotation evidence. Dataset versions can be marked frozen through the export workflow.

## Workspace Map

| Workspace | Primary purpose |
| --- | --- |
| Dashboard | View workflow progress and dataset status. |
| Data foundation | Inspect the relationship between source files, database records, and export artifacts. |
| Personnel and assignments | Coordinate member availability and batch allocation. |
| Collection | Capture and hand off article and image material. |
| Processing | Validate records and prepare samples for annotation. |
| Annotation | Save drafts and submit labels with evidence. |
| Progress | Review the signed-in member's work history and output. |
| Quality control | Review submissions, conflicts, and adjudication decisions. |
| Final dataset | Inspect final eligibility and materialize versioned exports. |
| System health | Inspect integration status and synchronization jobs. |

## Design Decisions

- **Keep raw and processed data separate.** Source preservation supports later checks and corrections.
- **Treat handoff as part of the product.** Each team needs an explicit transition into the next stage, not just another spreadsheet.
- **Retain evidence and review history.** Label disagreements are decisions to review, not values to overwrite without context.
- **Separate submission from file synchronization.** External storage jobs have their own status and recovery path.
- **Do not confuse targets with results.** Only eligible records belong in the final output.

## Product Boundaries

- This is a data workflow application, not a trained clickbait classifier or a claim of model accuracy.
- Optional AI-assisted extraction does not replace human labeling, review, or adjudication.
- Research targets and planning documents are not verified dataset counts or benchmark results.
- Production workspaces require authentication. No public login or production credentials are supplied here.
- Screenshots show limited workflow examples, not a downloadable dataset. Account details and selected internal identifiers are redacted; no login credentials or production exports are supplied.

[Back to the product overview](../README.md)

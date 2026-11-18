# Workflow Diagram

`dataset-workflow.svg` documents the application workflow, not a screenshot or a claim about current deployment status. Follow the stage numbers and arrows: assign, collect, process, annotate, review and adjudicate, then version and export.

## Tool Mapping

| Tool or platform | Role represented in the diagram |
| --- | --- |
| Next.js and React | Role-based web workspace and application routes. |
| Supabase | Authentication, structured records, assignments, annotations, and review state. |
| Google Drive | Source files, batch artifacts, synchronization, and exported files. |
| DeepSeek | Optional collection-time extraction assistance, not automated annotation or adjudication. |
| Google Sheets | Report workbook creation, not a required intermediate format for every final record. |
| TypeScript and Tailwind CSS | Application implementation and styling. |
| Vercel | Deployment configuration included in the repository; the logo is not a live-service status indicator. |

The diagram simplifies asynchronous synchronization and retries. Its arrows describe logical record handoffs, not a claim that every depicted service runs synchronously in every request. Final eligibility still requires complete annotations, QC approval, and no unresolved conflicts.

## Logo Sources

Brand glyphs are sourced from the Simple Icons project at the revision recorded in `logo-sources.json`. That file records the upstream asset, brand reference, and color for each logo. Original SVG glyphs are kept in `logos/`; copies of their paths are embedded in the diagram so GitHub can display it without external image requests or scripts.

The Simple Icons collection is distributed under CC0-1.0; its license is retained in `LICENSE.icons.txt`. Brand names and marks belong to their respective owners and remain subject to their trademark and brand-use policies. Their use here identifies the project's technologies and integrations; it does not imply endorsement.

[Back to the workflow](../../../README.md#the-workflow)

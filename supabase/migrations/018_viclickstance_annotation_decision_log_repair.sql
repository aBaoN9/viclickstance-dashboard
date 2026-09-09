begin;

create table if not exists public.annotation_decision_logs (
  decision_id text primary key,
  headline_example text not null,
  disputed_labels text not null,
  final_decision text not null,
  reason text not null,
  guideline_section text,
  decision_date date not null default current_date,
  approved_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

alter table public.annotation_decision_logs enable row level security;

insert into public.annotation_decision_logs (
  decision_id,
  headline_example,
  disputed_labels,
  final_decision,
  reason,
  guideline_section,
  decision_date,
  approved_by,
  created_at
)
select
  decision.decision_id,
  sample.headline_annotation,
  conflict.conflict_type,
  (
    jsonb_build_object('clickbait_label', decision.final_clickbait_label)
    || decision.final_strategy_labels
    || decision.final_evidence
  )::text,
  decision.decision_note,
  'Annotation Guideline sections 24-25',
  (decision.decided_at at time zone 'Asia/Ho_Chi_Minh')::date,
  decision.decided_by,
  decision.decided_at
from public.adjudication_decisions decision
join public.conflict_cases conflict on conflict.id = decision.conflict_case_id
join public.processed_samples sample on sample.sample_id = conflict.sample_id
on conflict (decision_id) do nothing;

insert into public.qc_reviews (
  sample_id,
  reviewer_id,
  qc_status,
  issue_type,
  issue_note,
  reviewed_at
)
select
  conflict.sample_id,
  decision.decided_by,
  'PASS',
  'ADJUDICATED',
  decision.decision_note,
  decision.decided_at
from public.adjudication_decisions decision
join public.conflict_cases conflict on conflict.id = decision.conflict_case_id
where not exists (
  select 1
  from public.qc_reviews review
  where review.sample_id = conflict.sample_id
    and review.qc_status = 'PASS'
    and review.issue_type = 'ADJUDICATED'
);

update public.annotation_assignments assignment
set status = 'REVIEWED'
where assignment.status = 'SUBMITTED'
  and exists (
    select 1
    from public.conflict_cases conflict
    join public.adjudication_decisions decision on decision.conflict_case_id = conflict.id
    where conflict.sample_id = assignment.sample_id
  );

commit;

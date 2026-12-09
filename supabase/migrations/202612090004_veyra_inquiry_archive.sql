-- VEYRA admin inbox: reversible inquiry archive.
-- Apply after 202612090003_veyra_admin_inbox.sql.
alter table public.veyra_inquiries
  add column if not exists deleted_at timestamptz;

create index if not exists veyra_inquiries_active_created_idx
  on public.veyra_inquiries(created_at desc)
  where deleted_at is null;

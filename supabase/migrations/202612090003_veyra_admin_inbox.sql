-- VEYRA admin inbox: apply after 202612090002_veyra_inquiries_p0.sql.
alter table public.veyra_inquiries
  add column if not exists status text not null default 'new'
  check (status in ('new','in_progress','done'));

create index if not exists veyra_inquiries_status_created_idx
  on public.veyra_inquiries(status, created_at desc);

-- The service-role key stays server-side. Only allowlisted Supabase Auth users
-- can reach the admin API, which uses this role to read/update/delete records.
grant select, update, delete on public.veyra_inquiries to service_role;

-- ลบแถวออกจากสต็อคการ์ด (ซ่อนถาวร) — admin / store_head เท่านั้น
-- ไม่ลบข้อมูลจริงในตาราง stock_transactions และไม่เปลี่ยนยอดคงเหลือ
-- (ข้อมูลยังอยู่ในฐานข้อมูล กู้คืนได้: update public.stock_transactions set card_hidden = false where id = '...';)

alter table public.stock_transactions
  add column if not exists card_hidden boolean not null default false;

create or replace function public.hide_stock_transaction_row(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'กรุณาเข้าสู่ระบบ';
  end if;

  if not exists (
    select 1 from public.user_roles ur
     where ur.user_id = v_user_id and ur.role::text in ('admin', 'store_head')
  ) then
    raise exception 'เฉพาะ Admin หรือหัวหน้าสโตร์เท่านั้นที่ลบแถวได้';
  end if;

  update public.stock_transactions set card_hidden = true where id = p_id;
  if not found then
    raise exception 'ไม่พบรายการความเคลื่อนไหวนี้';
  end if;
end;
$$;

revoke all on function public.hide_stock_transaction_row(uuid) from public, anon;
grant execute on function public.hide_stock_transaction_row(uuid) to authenticated;

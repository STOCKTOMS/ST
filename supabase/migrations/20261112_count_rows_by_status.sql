-- นับจำนวนแถวต่อสถานะในครั้งเดียว (แทนการยิง count ทีละสถานะ ~15-20 request ต่อการเปิดแดชบอร์ด)
-- security invoker: RLS ของผู้ใช้ที่เรียกยังมีผลเหมือนเดิม ผู้เบิกจะนับได้เฉพาะใบที่ตัวเองมีสิทธิ์เห็น
-- อนุญาตเฉพาะ 2 ตารางนี้เท่านั้น (กัน SQL injection ผ่านชื่อตาราง)

create or replace function public.count_rows_by_status(p_table text)
returns table(status text, total bigint)
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if p_table not in ('stock_requests', 'stock_return_requests') then
    raise exception 'table not allowed: %', p_table;
  end if;

  return query execute format(
    'select status::text, count(*)::bigint from public.%I group by status',
    p_table
  );
end;
$$;

revoke all on function public.count_rows_by_status(text) from public;
grant execute on function public.count_rows_by_status(text) to authenticated;

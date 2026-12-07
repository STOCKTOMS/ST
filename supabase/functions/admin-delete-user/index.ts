import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
// จำกัดให้เรียกจากเว็บของเราเท่านั้นด้วย secret ALLOWED_ORIGIN (เช่น https://toms-stock.example.workers.dev)
// ถ้าไม่ตั้ง จะเป็น '*' เหมือนเดิม
const ALLOWED_ORIGIN = (Deno.env.get('ALLOWED_ORIGIN') ?? '').trim().replace(/\/$/, '') || '*';
const corsHeaders = {'Access-Control-Allow-Origin': ALLOWED_ORIGIN,'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json; charset=utf-8'};
function reply(status:number, body:Record<string,unknown>){return new Response(JSON.stringify(body),{status,headers:corsHeaders});}

// ตารางประวัติที่อ้างถึงผู้ใช้ — ถ้ามีข้อมูลในตารางใดตารางหนึ่ง จะไม่อนุญาตให้ลบ (ให้ปิดใช้งานแทน) เพื่อรักษาประวัติ
// ตาราง/คอลัมน์ที่ยังไม่มีในฐานข้อมูลจะถูกข้ามอัตโนมัติ
const HISTORY_CHECKS: { table: string; column: string; label: string }[] = [
  { table: 'stock_requests', column: 'requester_id', label: 'ใบเบิก' },
  { table: 'stock_return_requests', column: 'requester_id', label: 'ใบคืน' },
  { table: 'stock_issues', column: 'issued_by', label: 'การจ่ายวัสดุ' },
  { table: 'stock_transactions', column: 'performed_by', label: 'ความเคลื่อนไหวสต็อก' },
  { table: 'approval_actions', column: 'approver_id', label: 'ประวัติการอนุมัติ' },
];
// รหัสผิดพลาดที่แปลว่า "ไม่มีตาราง/คอลัมน์นี้ในฐานข้อมูล" (Postgres / PostgREST)
const MISSING_CODES = new Set(['42P01', '42703', 'PGRST205', 'PGRST204']);

Deno.serve(async(req)=>{
 if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
 if(req.method!=='POST') return reply(405,{success:false,message:'รองรับเฉพาะ POST'});
 const url=Deno.env.get('SUPABASE_URL'); const anon=Deno.env.get('SUPABASE_ANON_KEY')||Deno.env.get('SUPABASE_PUBLISHABLE_KEY'); const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!url||!anon||!service) return reply(500,{success:false,message:'ตั้งค่า Supabase secrets ไม่ครบ'});
 const authorization=req.headers.get('Authorization'); if(!authorization) return reply(401,{success:false,message:'กรุณาเข้าสู่ระบบ'});
 const callerClient=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const {data:{user:caller},error:authError}=await callerClient.auth.getUser(); if(authError||!caller) return reply(401,{success:false,message:'กรุณาเข้าสู่ระบบใหม่'});
  const {data:adminRole,error:roleError}=await admin.from('user_roles').select('id').eq('user_id',caller.id).eq('role','admin').maybeSingle(); if(roleError) throw roleError; if(!adminRole) return reply(403,{success:false,message:'เฉพาะ Admin เท่านั้นที่ลบผู้ใช้งานได้'});
  const body=await req.json(); const userId=typeof body.user_id==='string'?body.user_id:''; if(!userId) return reply(400,{success:false,message:'ไม่พบ user_id'}); if(userId===caller.id) return reply(400,{success:false,message:'ไม่สามารถลบบัญชีตนเองได้'});
  const {data:profile,error:profileError}=await admin.from('profiles').select('user_id,employee_code').eq('user_id',userId).maybeSingle(); if(profileError) throw profileError; if(!profile) return reply(404,{success:false,message:'ไม่พบข้อมูลผู้ใช้งาน'});

  // ตรวจประวัติทุกตาราง (เดิมตรวจแค่ใบเบิก)
  const found: string[] = [];
  for(const c of HISTORY_CHECKS){
   const {count,error}=await admin.from(c.table).select('*',{count:'exact',head:true}).eq(c.column,userId);
   if(error){
    if(MISSING_CODES.has(String(error.code))){ console.warn('admin-delete-user: ข้ามการตรวจ',c.table,c.column,error.code); continue; }
    throw error;
   }
   if((count||0)>0) found.push(`${c.label} ${count} รายการ`);
  }
  if(found.length) return reply(409,{success:false,message:`ไม่สามารถลบผู้ใช้งานนี้ได้ เนื่องจากมีประวัติ: ${found.join(', ')} เพื่อรักษาประวัติเดิม กรุณาใช้ปุ่มปิดใช้งานแทน`});

  // ลบบัญชีก่อน ถ้าล้มเหลวจะยังไม่มีอะไรเปลี่ยน (เดิมลบทะเบียนก่อน แล้วค่อยลบบัญชี ทำให้ข้อมูลค้างครึ่งๆ กลางๆ ได้)
  const {error:deleteError}=await admin.auth.admin.deleteUser(userId); if(deleteError) throw deleteError;

  let warning='';
  if(profile.employee_code){
   const {error:dirError}=await admin.from('employee_directory').delete().eq('employee_code',profile.employee_code);
   if(dirError){ console.error('admin-delete-user: ลบทะเบียนพนักงานไม่สำเร็จ',dirError); warning=' (แต่ลบรายชื่อในทะเบียนพนักงานไม่สำเร็จ กรุณาลบรายชื่อนั้นเอง)'; }
  }
  return reply(200,{success:true,message:`ลบข้อมูลผู้ใช้งานสำเร็จ${warning}`});
 }catch(error){console.error('admin-delete-user error:',error);return reply(500,{success:false,message:error instanceof Error?error.message:'เกิดข้อผิดพลาดในการลบผู้ใช้งาน'});}
});

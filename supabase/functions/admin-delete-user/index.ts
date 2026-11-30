import { createClient } from 'npm:@supabase/supabase-js@2';
const corsHeaders = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json; charset=utf-8'};
function reply(status:number, body:Record<string,unknown>){return new Response(JSON.stringify(body),{status,headers:corsHeaders});}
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
  const {count,error:requestError}=await admin.from('stock_requests').select('id',{count:'exact',head:true}).eq('requester_id',userId); if(requestError) throw requestError;
  if((count||0)>0) return reply(409,{success:false,message:`ไม่สามารถลบผู้ใช้งานนี้ได้ เนื่องจากมีประวัติใบเบิก ${count} รายการ เพื่อรักษาประวัติเดิม กรุณาใช้ปุ่มปิดใช้งานแทน`});
  if(profile.employee_code){const {error:dirError}=await admin.from('employee_directory').delete().eq('employee_code',profile.employee_code); if(dirError) throw dirError;}
  const {error:deleteError}=await admin.auth.admin.deleteUser(userId); if(deleteError) throw deleteError;
  return reply(200,{success:true,message:'ลบข้อมูลผู้ใช้งานสำเร็จ'});
 }catch(error){console.error('admin-delete-user error:',error);return reply(500,{success:false,message:error instanceof Error?error.message:'เกิดข้อผิดพลาดในการลบผู้ใช้งาน'});}
});

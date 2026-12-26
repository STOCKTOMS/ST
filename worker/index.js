// ทำงานเฉพาะ /assets/* : ไฟล์ที่ไม่มีแล้วต้องตอบ 404 ไม่ใช่หน้าเว็บ (เบราว์เซอร์จะจำผิดไว้ 1 ปี)
export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);
    if ((response.headers.get('content-type') || '').includes('text/html')) {
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    return response;
  },
};

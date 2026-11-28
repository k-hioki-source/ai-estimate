import {NextRequest,NextResponse} from 'next/server';
import {adminClient} from '../../../../lib/google-calendar-auth';
import {publicBookingEnabled} from '../../../../lib/consultation-availability';
import {limitedBody} from '../../../../lib/consultation-public';
import {rescheduleConsultation} from '../../../../lib/consultation-reschedule';
export async function POST(req:NextRequest){
 if(!publicBookingEnabled)return NextResponse.json({error:'Not found'},{status:404});
 try{
 const bearer=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];if(!bearer)return NextResponse.json({error:'ログインが必要です。'},{status:401});
 const db=adminClient();const {data:{user},error}=await db.auth.getUser(bearer);if(error||!user)return NextResponse.json({error:'ログインが必要です。'},{status:401});
 const b=await limitedBody(req);if(typeof b.id!=='string'||typeof b.start!=='string')throw Error('入力を確認してください。');
 const {data:row,error:e}=await db.from('consultation_bookings').select('customer_id').eq('id',b.id).single();
 const {data:profile}=await db.from('profiles').select('role').eq('id',user.id).single();if(e||row.customer_id!==user.id&&profile?.role!=='admin')return NextResponse.json({error:'権限がありません。'},{status:403});
 return NextResponse.json(await rescheduleConsultation(b.id,b.start));
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'日程変更に失敗しました。'},{status:409});}
}

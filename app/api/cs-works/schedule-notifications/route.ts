import {NextRequest,NextResponse} from 'next/server';
import {timingSafeEqual} from 'node:crypto';
import {sendConsultationMailQueue} from '../../../../lib/consultation-public';
import {sendScheduleNotifications} from '../../../../lib/cs-works/schedule-notifications';
export async function GET(req:NextRequest){
 const secret=process.env.CRON_SECRET,auth=req.headers.get('authorization')??'',expected=`Bearer ${secret}`;
 if(!secret||auth.length!==expected.length||!timingSafeEqual(Buffer.from(auth),Buffer.from(expected)))return NextResponse.json({error:'Unauthorized'},{status:401});
 try{return NextResponse.json({schedule:await sendScheduleNotifications(),consultation:await sendConsultationMailQueue()});}catch{return NextResponse.json({error:'Notification processing failed'},{status:503});}
}

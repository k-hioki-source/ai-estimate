'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { getSupabaseBrowserClient } from '../../lib/supabase/client';

import {trialCouponEnabled,useTrialCouponPromotion} from '../../lib/cs-works/trial-coupon-client';
import {invitationUIEnabled,signupInvitationHash} from '../../lib/cs-works/invitations-client';
import {TrialCouponSignupNote} from '../../components/cs-works/TrialCoupon';
import { productionConsultationPath } from '@/lib/cs-works/production-consultation';

export default function SignupPage() {
  const promotionActive=useTrialCouponPromotion();
  const [returnTo, setReturnTo] = useState('/mypage');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setReturnTo(['/', '/invite', productionConsultationPath].includes(params.get('returnTo') || '') ? params.get('returnTo')! : '/mypage');
  }, []);
  const [companyName,setCompanyName]=useState('');
  const [email,setEmail]=useState(''); const [password,setPassword]=useState(''); const [confirm,setConfirm]=useState('');
  const [error,setError]=useState(''); const [done,setDone]=useState(false); const [loading,setLoading]=useState(false);
  async function handleSubmit(e:FormEvent){
    e.preventDefault(); setError('');
    if(trialCouponEnabled && !companyName.trim()){setError('会社名・事業者名を入力してください。');return;}
    if(password.length<8){setError('パスワードは8文字以上で設定してください。');return;}
    if(password!==confirm){setError('確認用パスワードが一致しません。');return;}
    setLoading(true); const supabase=getSupabaseBrowserClient();
    const redirectTo=`${window.location.origin}${returnTo}`;
    const inviteHash = invitationUIEnabled && returnTo === '/invite' ? await signupInvitationHash().catch(() => undefined) : undefined;
    const {error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:redirectTo,data:{
      ...(trialCouponEnabled ? {company_name:companyName.trim()} : {}),
      ...(inviteHash ? {csworks_invitation_hash:inviteHash} : {}),
    }}}); setLoading(false);
    if(error){setError(error.message.includes('already')?'このメールアドレスはすでに登録されています。':'会員登録を完了できませんでした。入力内容をご確認ください。');return;}
    setDone(true);
  }
  if(done) return <main className="authPage"><section className="authCard"><div className="authBrand">CS Works</div><h1>確認メールを送信しました</h1><p className="authLead"><strong>{email}</strong> 宛に確認メールを送りました。メール内のリンクをクリックすると登録が完了します。</p><Link className="primaryButton authButtonLink" href={returnTo === '/mypage' ? '/login' : '/login?returnTo=' + encodeURIComponent(returnTo)}>ログイン画面へ</Link><Link className="backLink" href="/">← AI概算見積りへ戻る</Link></section></main>;
  return <main className="authPage"><section className="authCard"><div className="authBrand">CS Works</div><h1>無料会員登録</h1><p className="muted">{returnTo === '/' ? '作成した概算見積りは一時的に保持されています。登録完了後、見積り画面に戻ってMy Pageへ保存できます。' : '事業者向けの無料アカウントを作成します。'}</p>
    {promotionActive&&<TrialCouponSignupNote />}
    <form onSubmit={handleSubmit} className="authForm">
      {trialCouponEnabled&&<div><label htmlFor="signup-company">会社名・事業者名</label><input id="signup-company" autoComplete="organization" required maxLength={200} value={companyName} onChange={e=>setCompanyName(e.target.value)} /></div>}
      <div><label>メールアドレス</label><input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} /></div>
      <div><label>パスワード</label><input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={e=>setPassword(e.target.value)} /><div className="fieldHint">8文字以上</div></div>
      <div><label>パスワード（確認）</label><input type="password" autoComplete="new-password" required value={confirm} onChange={e=>setConfirm(e.target.value)} /></div>
      {error&&<div className="errorBox">{error}</div>}<button className="primaryButton" disabled={loading}>{loading?'登録中…':'無料会員登録'}</button>
    </form><p className="authFoot">すでに会員の方は <Link href={returnTo === '/mypage' ? '/login' : '/login?returnTo=' + encodeURIComponent(returnTo)}>ログイン</Link></p><Link className="backLink" href="/">← AI概算見積りへ戻る</Link></section></main>;
}

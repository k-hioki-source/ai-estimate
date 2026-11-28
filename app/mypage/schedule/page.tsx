import Link from 'next/link';
import ProductionSchedule from '../../../components/cs-works/ProductionSchedule';

export default function Page() {
  return (
    <main style={{maxWidth:1500,margin:'auto',padding:20}}>
      <nav aria-label="ページ移動">
        <Link href="/mypage" style={{display:'inline-flex',alignItems:'center',minHeight:44,padding:'10px 16px',border:'1px solid #cbd8e5',borderRadius:8,background:'#fff',color:'#18324d',fontWeight:600,textDecoration:'none'}}>
          ← マイページへ戻る
        </Link>
      </nav>
      <ProductionSchedule/>
    </main>
  );
}

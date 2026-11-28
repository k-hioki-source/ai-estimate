import './landing.css';
import EstimateForm from '../components/EstimateForm';

export default function HomePage() {
  return <main className="container cswLandingPage">{process.env.NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING==='true'&&<section style={{padding:24,margin:'24px 0',borderRadius:16,background:'#eaf4f7'}}><h2>制作のご相談から、納品まで。</h2><p>イラスト制作・お見積りについて、30分の無料オンライン相談をご利用いただけます。</p><a href="/consultations" style={{display:'inline-block',padding:'12px 20px',background:'#087f8c',color:'#fff',borderRadius:8}}>無料オンライン相談予約 →</a><p>会員登録不要</p></section>}<EstimateForm mode="landing" showEstimateExamples={process.env.ESTIMATE_REVIEWS_ENABLED === '1'} /></main>;
}

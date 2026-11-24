import { estimateLineArt, estimateSingleProductLineArt, type LineArtScope } from './lineArtEstimate';
import { traceDetailHours } from './traceDetailEstimate';
import { isPhotoAlignedRealProduct, estimateRealProductSteps } from './realProductEstimate';
import { hasRequestedAngleChange } from './estimateScope';
export type MasterEstimateInput = {
  sourceType: string;
  usage: string;
  style: string;
  quantity: number;
  notes?: string;
  workType?: string;
  difficultyScore?: number;
  coloringComplexity?: number;
  colorFinish?: 'surface_shading';
  hasCombinedComposition?: boolean;
  partDensity?: number;
  visibleComponentCount?: number;
  repeatedDetailCount?: number;
  lineDifficulty?: number;
  structureComplexity?: number;
  isExplodedView?: boolean;
  hasLeaderLines?: boolean;
  hasPartNumbers?: boolean;
  isIndustrialProduct?: boolean;
  aiSummary?: string;
  lineArtScope?: LineArtScope;
};

type Adjustment = { key: string; label: string; hours: number };

type MasterCategory = {
  key: string;
  label: string;
  baseHours: number;
  reason: string;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const ceilHalf = (n: number) => Math.ceil(n * 2) / 2;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function includesAny(text: string, words: string[]) {
  return words.some((word) => text.includes(word));
}

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/ｄ/g, 'd')
    .replace(/Ｄ/g, 'd');
}

// AI説明中の「複雑な形状もない」等を肯定的な高密度根拠と誤認しない。
// 数値スコアによる高密度判定はこの関数の対象外。
function hasPositiveColorComplexity(aiText: string) {
  const keywords = ['多くの細部', '細かいパーツ', '複雑な形状', '高密度'];
  for (const keyword of keywords) {
    let start = 0;
    while (true) {
      const index = aiText.indexOf(keyword, start);
      if (index < 0) break;
      start = index + keyword.length;
      const tail = aiText.slice(start).split(/[。\n、，,.！!？?]/, 1)[0].slice(0, 18);
      // キーワード直後の否定・不要・少量表現だけを除外する。
      const negated = /^(?:が|は|も|を|の|で|では|などが|などは|なども|という)?(?:ほとんど|あまり)?(?:ない|なく|なし|不要|少な|乏し|見られない|認められない|必要ない|必要としない|求められない|ではない|ではなく|でない)/.test(tail);
      if (!negated) return true;
    }
  }
  return false;
}

function hasExplicitCutaway(userText: string) {
  return includesAny(userText, [
    '断面図', '断面を', '断面で', '透過図', '透過表現', '透過して',
    'カットモデル', '内部構造を表示', '内部構造を見せ'
  ]);
}

function aiPositiveCutaway(aiText: string) {
  const mentions = includesAny(aiText, ['断面図', '断面表現', '透過図', '透過表現', 'カットモデル']);
  const negates = includesAny(aiText, [
    '断面ではない', '断面図ではない', '断面図や分解図ではなく', '断面図や分解図ではない', '断面や分解図ではなく', '断面や分解図ではない', '断面不要', '断面は不要', '断面表現は不要',
    '透過ではない', '透過図ではない', '透過不要', '透過は不要', '透過表現は不要',
    '内部構造が少ない', '内部構造は少ない', '内部構造なし', '内部構造はない'
  ]);
  return mentions && !negates;
}

function chooseCategory(input: MasterEstimateInput, userText: string, aiText: string, text: string): MasterCategory {
  const style = input.style;
  const workType = input.workType || '';
  const sourceType = input.sourceType;
  const difficulty = input.difficultyScore || 0;
  const dense = (input.partDensity || 0) >= 70 || (input.lineDifficulty || 0) >= 70;

  // Customer scope takes precedence over AI-inferred finish for explanatory cutaways.
  const explanatoryCutaway =
    sourceType === 'reference_drawing' && style === 'color' &&
    /カット図|カットモデル|立体断面図|3d断面図/.test(userText) &&
    /仕組み|しくみ|構造説明|構造を説明|構造を示|構造が分か|構造がわか/.test(userText) &&
    !/リアル|写実|質感|金属光沢|フォトリアル|分解図|断面(?:図|表現)?(?:は|が)?不要|カット図(?:は|が)?不要|複数(?:の)?(?:製品|機器|装置)/.test(userText);
  if (explanatoryCutaway) {
    return {
      key: 'color_explanatory_cutaway',
      label: '構造説明用カラー立体カット図',
      baseHours: 6,
      reason: '構造説明用の立体カット図として、作図6時間と部品の色分け・簡潔な陰影2時間を基準に算出しました。',
    };
  }

  const lineArt = input.lineArtScope && estimateLineArt(input.lineArtScope);
  const detailHours = traceDetailHours(input);
  const calibratedSingle = estimateSingleProductLineArt(input);
  if (detailHours && !calibratedSingle && !input.isExplodedView && !includesAny(userText, ['分解図', '分解状態', '爆発図'])) {
    return { key: 'photo_component_detail', label: '写真トレース・複数部品と反復細部', baseHours: detailHours,
      reason: `画像内の${input.visibleComponentCount}ユニット・穴や端子など約${input.repeatedDetailCount}細部を考慮` };
  }

  // 分解図はユーザー入力または明示フラグを優先。
  const userExplicitExploded = includesAny(userText, ['分解図', '分解状態', '爆発図']);
  if (input.isExplodedView || userExplicitExploded) {
    const complexExploded =
      dense ||
      difficulty >= 60 ||
      (input.usage === 'parts' && difficulty >= 50) ||
      input.hasLeaderLines === true ||
      input.hasPartNumbers === true ||
      includesAny(userText, ['30部品', '40部品', '50部品', '部品多数', '部品点数', '複雑']);

    if (lineArt && input.lineArtScope?.workflow === 'arrange_exploded') {
      const arrangement = complexExploded ? 3 : 1.5;
      return { key: 'line_art_exploded', label: '分解図・工程別', baseHours: lineArt.hours + arrangement,
        reason: `線画${lineArt.hours}時間＋部品の分離・配置${arrangement}時間` };
    }
    if (complexExploded) {
      return { key: 'exploded_complex', label: '分解図・高密度', baseHours: 6, reason: '線量・部品・番号・引出線などが多い分解図トレースの基準' };
    }
    return { key: 'exploded', label: '分解図・標準', baseHours: 3, reason: '比較的単純な分解図トレースの基準' };
  }

  if (includesAny(text, ['cgアニメーション', '3dcgアニメーション', '3dアニメーション'])) {
    return { key: 'cg_animation', label: 'CGアニメーション', baseHours: 24, reason: 'CADあり・10秒程度のCGアニメーション基準' };
  }
  if (includesAny(text, ['2dアニメーション', 'アニメーション制作']) && !text.includes('3d')) {
    return { key: '2d_animation', label: '2Dアニメーション', baseHours: 8, reason: '作成済みイラストを使う10秒程度の2Dアニメーション基準' };
  }
  if (includesAny(text, ['3dcg', '3d cg', 'レンダリング', '製品cg'])) {
    if (includesAny(text, ['モデリング', '写真から3d', '図面から3d', '新規モデル'])) {
      return { key: '3dcg_modeling', label: '3DCG・モデリング', baseHours: 24, reason: '写真・図面から新規モデリング＋CG1カット基準' };
    }
    if (includesAny(text, ['透過', '内部構造', '構造説明'])) {
      return { key: '3dcg_structure', label: '3DCG・構造説明', baseHours: 18, reason: 'CADから外装透過・内部部品強調CG基準' };
    }
    return { key: '3dcg_cad', label: '3DCG・CADあり', baseHours: 12, reason: '支給CAD整理＋マテリアル設定＋CG1カット基準' };
  }
  if (workType === '3d_conversion') {
    return { key: '3dcg_modeling', label: '3DCG・モデリング', baseHours: 24, reason: '2D/PDF図面から立体構造を再構築する基準' };
  }

  const userExplicitPatentDrawing = includesAny(userText, ['特許', '特許図面', '意匠図', '技術図面']);
  if (userExplicitPatentDrawing) {
    return { key: 'patent', label: '特許・技術図面', baseHours: 6, reason: 'ユーザーが特許・技術図面を明示したため、その制作基準を優先' };
  }

  // v4: アイソメ構成図を一般的なサイエンス概念図から分離。
  const explicitIsometric = includesAny(userText, ['アイソメ', 'アイソメトリック']);
  if (explicitIsometric && style === 'color' && sourceType === 'reference_drawing') {
    return { key: 'isometric_composition', label: 'アイソメ・構成イラスト', baseHours: 10, reason: '複数要素をアイソメ視点で整理・配置するカラー構成図の基準' };
  }

  if (isPhotoAlignedRealProduct(input)) {
    const steps = estimateRealProductSteps({ ...input, calibratedLineHours: calibratedSingle?.hours });
    return { key: 'real_product_photo', label: 'リアルイラスト・写真支給・工程別', baseHours: steps.hours, reason: `形状・可視部品による線画${steps.lineHours}時間＋材質・陰影による彩色${steps.colorHours}時間` };
  }

  // v4: 設備・製品の標準概念図は7.5h。研究・サイエンス系の高度な概念設計は別カテゴリ。
  if (workType === 'concept_diagram' || includesAny(userText, ['概念図', 'システム図', 'フロー図'])) {
    const scienceHeavy = includesAny(userText, [
      'サイエンス', '研究', '研究発表', '学術', '論文', '核融合', '原理説明', '技術概念'
    ]);
    if (scienceHeavy) {
      return { key: 'science_concept', label: 'サイエンス・概念図', baseHours: 12, reason: '研究・技術内容を理解して情報設計する概念図の基準' };
    }
    return { key: 'equipment_concept', label: '設備・製品概念図', baseHours: 7.5, reason: '写真・図面を基に設備や製品の関係を整理する標準概念図の基準' };
  }

  if (includesAny(text, ['車体透過', '自動車構造', 'バッテリー', 'モーター']) && includesAny(text, ['車', '車両', '自動車', 'ev'])) {
    return { key: 'vehicle_structure', label: '自動車構造図', baseHours: 5, reason: '車体透過＋主要部品配置の自動車構造図基準' };
  }
  if (includesAny(text, ['自動車', '車両', 'トラック', 'バス']) && style === 'line') {
    return { key: 'vehicle_line', label: '自動車線画', baseHours: 3, reason: '車両外観1カットの取説品質線画基準' };
  }
  if (includesAny(text, ['ポンチ絵', 'ラフ', '手描き指示']) && sourceType === 'reference_drawing') {
    return { key: 'rough_drawing', label: 'ポンチ絵から作図', baseHours: 8, reason: '手描き指示＋写真から整ったイラストにする基準' };
  }
  if (includesAny(userText, ['写真にない', 'カバーを外', '別状態', '見えない部分']) || hasRequestedAngleChange(userText)) {
    return { key: 'new_state', label: '写真にない状態を作図', baseHours: 8, reason: 'ユーザー指示に写真にない状態・別アングル等が明示されたため' };
  }

  // Preserve structural and composition categories before calibrating exterior color work.
  const surfaceShadingRequested =
    /(?:影|陰影).{0,18}ハイライト.{0,18}(?:塗り分け|色面|色分け)|(?:影|陰影|ハイライト)を面で/.test(userText);
  const realisticFinishDeclined =
    /(?:写実|リアル)(?:的)?(?:な表現)?(?:ほど)?(?:までは?|でなくて|でなくても|でなく|ではなく|は不要|不要|なし|は必要ない)/.test(userText);
  const realisticFinishRequested = /(?:写実的|フォトリアル|写真のような)(?:な)?(?:質感|表現|仕上げ|に描)|(?:質感|金属光沢|映り込み|反射)を(?:忠実に)?再現/.test(userText);
  if (sourceType === 'reference_drawing' && style === 'color' && !input.hasCombinedComposition &&
      (realisticFinishDeclined || !realisticFinishRequested) &&
      ['realistic_illustration', 'technical_drawing', 'standard_trace', 'simple_trace'].includes(workType) &&
      !input.hasLeaderLines && !input.hasPartNumbers && !hasExplicitCutaway(userText) && !aiPositiveCutaway(aiText) &&
      input.lineArtScope?.workflow !== 'arrange_exploded' &&
      (surfaceShadingRequested || input.colorFinish === 'surface_shading' || realisticFinishDeclined)) {
    const shapeScores = [input.partDensity, input.lineDifficulty, input.structureComplexity];
    const denseShape = shapeScores.filter(score => (score ?? 0) >= 80).length >= 2;
    const reconstruct = input.lineArtScope?.workflow === 'reconstruct' ||
      /オリジナル|新規作図|描き起こし/.test(userText);
    const lineHours = reconstruct
      ? (denseShape ? 5 : 4) + (input.lineArtScope?.unclearRequiredDetails ? 0.5 : 0)
      : calibratedSingle?.hours ?? lineArt?.hours ?? (denseShape ? 5 : 2.5);
    const shading = surfaceShadingRequested || input.colorFinish === 'surface_shading';
    const complexity = input.coloringComplexity;
    const colorHours = !shading ? 1 : complexity === undefined ? 3 :
      complexity >= 85 ? 4 : complexity >= 65 ? 3.5 : complexity >= 40 ? 3 : 2;
    return {
      key: 'color_surface_shading',
      label: 'カラーイラスト・工程別',
      baseHours: lineHours + colorHours,
      reason: `作図${lineHours}時間＋カラー着色${colorHours}時間`,
    };
  }

  if (calibratedSingle && (style === 'line' || style === 'color' || style === 'real') &&
      (workType !== 'technical_drawing' || input.lineArtScope?.workflow !== 'trace') && !hasExplicitCutaway(userText) &&
      input.lineArtScope?.workflow !== 'arrange_exploded') {
    const finish = style === 'line' ? 0 : style === 'color' ? ((input.coloringComplexity ?? 0) >= 65 ? 2 : 1)
      : estimateRealProductSteps(input).colorHours;
    return { key: 'line_art_calibrated', label: calibratedSingle.label + (style === 'line' ? '' : '・彩色あり'),
      baseHours: calibratedSingle.hours + finish,
      reason: finish ? `線画${calibratedSingle.hours}時間＋彩色${finish}時間` : `支給資料と完成図に残す線から線画${calibratedSingle.hours}時間` };
  }

  // v4: 写真ベースのリアル表現を難易度で3段階化（6 / 10 / 20h）。
  // 画像解析のdifficultyScoreを主軸にし、単純な単体製品と複雑な設備機械を分離。
  if (style === 'real' && sourceType === 'photo_trace') {
    if (difficulty >= 82 || dense || (input.structureComplexity || 0) >= 80) {
      return { key: 'real_photo_complex', label: 'リアルイラスト・写真トレース・複雑', baseHours: 20, reason: '配管・機器・部品が多い複雑な機械製品のリアル表現基準' };
    }
    if (difficulty >= 70 && includesAny(aiText, ['曲面', '凹凸', '通気口', '細部', '部品', '複雑'])) {
      return { key: 'real_photo_standard', label: 'リアルイラスト・写真トレース・標準', baseHours: 10, reason: '曲面・凹凸・細部表現を含む単体製品のリアル表現基準' };
    }
    return { key: 'real_photo_simple', label: 'リアルイラスト・写真トレース・簡易', baseHours: 6, reason: '形状が比較的整理された単体製品のリアル表現基準' };
  }

  if (style === 'real') {
    return { key: 'real', label: 'リアルイラスト', baseHours: 10, reason: '資料から形状を構成するリアル表現（質感・光沢・陰影）基準' };
  }
  if (workType === 'realistic_illustration') {
    return { key: 'real', label: 'リアルイラスト', baseHours: 10, reason: 'AIがリアル表現と判定した場合の基準' };
  }

  // v4: カラーは標準4h、高密度・複雑形状は5h。
  if (style === 'color') {
    const complexColor =
      dense ||
      difficulty >= 65 ||
      hasPositiveColorComplexity(aiText);
    if (complexColor) {
      return { key: 'color_complex', label: 'カラーイラスト・高密度', baseHours: 5, reason: '細部・形状分割・色分けが多いカラーイラスト基準' };
    }
    return { key: 'color', label: 'カラーイラスト', baseHours: 4, reason: '標準的な製品カラーイラスト基準' };
  }

  // 断面・透過カテゴリは明示的な制作指示だけで選択する。
  if (hasExplicitCutaway(userText)) {
    return { key: 'structure', label: '構造説明', baseHours: 6, reason: 'ユーザーが断面・透過・内部構造表示を明示したため' };
  }

  if (input.usage === 'manual' && sourceType === 'cad_conversion') {
    return { key: 'manual_cad', label: '取説イラスト・CAD', baseHours: 2.5, reason: 'CAD/XVLから不要部品を整理する取説線画基準' };
  }
  if (
    input.usage === 'manual' &&
    sourceType === 'reference_drawing' &&
    style === 'line' &&
    (dense || difficulty >= 60)
  ) {
    return { key: 'manual_dense', label: '取説イラスト・高密度', baseHours: 6, reason: '複数部品・細部・線量の多い取説用線画を新規作図する基準' };
  }
  // 新規作図の外形・曲面・部品重なりを評価。単一スコアだけでは4hにしない。
  // AIの否定表現や「部品点数は多くない」だけでは複雑と判定しない。
  if (input.usage === 'manual' && sourceType === 'reference_drawing' && style === 'line') {
    const scores = [input.partDensity || 0, input.lineDifficulty || 0, input.structureComplexity || 0];
    // AI応答が欠落した場合の既定値50や、単なる「曲面がある」では4hにしない。
    const strongVisualFactors = scores.filter((score) => score >= 55).length;
    const explicitGeometry = includesAny(userText, [
      '曲面が多い', '複雑な曲面', '細部が多い', '細かな部品', '部品の重なり', '通気口', 'ギアケース', '保護カバー'
    ]);
    const aiGeometry = includesAny(aiText, [
      '曲面が多い', '複雑な曲面', '曲面形状', '細部が多い', '細かな部品',
      '部品の重なり', 'パーツの重なり', '曲面やパーツの重なり',
      '通気口', 'ギアケース', '保護カバー', '複数の曲面'
    ]);
    const clearSimple = includesAny(aiText, [
      '比較的単純', '形状は単純', '単純な外形', '細部が少ない', '形状が単純'
    ]);
    // 画像解析が正常に返した複数の形状根拠を重視。難易度50だけでは引き上げない。
    const isShapeComplex = !clearSimple && (
      (difficulty >= 55 && strongVisualFactors >= 2) ||
      (difficulty >= 55 && aiGeometry && strongVisualFactors >= 1) ||
      (difficulty >= 50 && explicitGeometry && (aiGeometry || strongVisualFactors >= 1))
    );
    if (isShapeComplex) {
      return { key: 'manual_shape_complex', label: '取説イラスト・曲面／細部が多い', baseHours: 4,
        reason: '新規作図で曲面・細部・重なりなどの複数根拠を確認した4時間基準' };
    }
    if ((difficulty <= 35 || (difficulty <= 45 && clearSimple)) && strongVisualFactors <= 1 && !explicitGeometry && !aiGeometry) {
      return { key: 'manual_simple', label: '取説イラスト・簡易作図', baseHours: 2,
        reason: '新規作図だが形状が単純で細部が少ない2時間基準' };
    }
  }
  if (input.usage === 'manual' && (includesAny(text, ['手', '操作', '作業者', '人物']) || sourceType === 'reference_drawing')) {
    return { key: 'manual', label: '取説イラスト', baseHours: 2.5, reason: '写真・既存資料から手・製品・操作状態を作図する基準' };
  }

  if (sourceType === 'photo_trace' && dense) {
    return { key: 'photo_complex', label: '写真トレース・複雑', baseHours: 5, reason: '細部・部品・線量の多い機械・製品の写真トレース基準' };
  }

  // v4: simple_traceでも機械的な円筒・楕円・同心円形状が複数ある場合は1.5h。
  // AIの形状説明を補助信号として使い、単純な外形中心の製品は従来どおり1h。
  if (sourceType === 'photo_trace' && workType === 'simple_trace' && style === 'line') {
    const geometricPrecision =
      includesAny(aiText, ['円筒', '楕円', '同心円', '円形部', 'ボス', 'フランジ', '配管接続']) ||
      (difficulty >= 35 && (input.structureComplexity || 0) >= 45);
    if (geometricPrecision) {
      return { key: 'photo_simple_precision', label: '写真トレース・簡単＋形状精度', baseHours: 1.5, reason: '円筒・楕円・同心円など機械形状の精度調整を含む簡易トレース基準' };
    }
    return { key: 'photo_simple', label: '写真トレース・簡単', baseHours: 1, reason: '簡易写真トレース判定を優先（単体・線画・構造作図なし）' };
  }

  return { key: 'photo', label: '写真トレース', baseHours: 1.5, reason: '工業製品1点・背景なし・形状変更なしの写真トレース基準' };
}

export function calculateMasterEstimate(input: MasterEstimateInput) {
  const userText = normalize(input.notes || '');
  const aiText = normalize(input.aiSummary || '');
  const text = normalize(`${userText} ${aiText}`);
  // AI説明文の否定表現を機械構造の肯定的な根拠として扱わない。
  const positiveAiText = aiText.replace(
    /複雑な(?:機械構造|機械要素|機械|構造)(?:や機械要素)?(?:が|は)?(?:なく|ない|少ない|不要|ではなく|ではない)/g,
    ''
  );
  const category = chooseCategory(input, userText, aiText, text);
  const scopeText = category.key === 'color_explanatory_cutaway' ? userText : text;
  const adjustments: Adjustment[] = [];
  const add = (key: string, label: string, hours: number, condition: boolean) => {
    if (condition) adjustments.push({ key, label, hours });
  };

  const categoryIncludesPerson = ['manual', 'rough_drawing'].includes(category.key);
  const categoryIncludesStructure = ['structure', 'vehicle_structure', '3dcg_structure', 'new_state', 'color_explanatory_cutaway'].includes(category.key);
  const categoryIncludesComplexity = [
    'photo_complex', 'exploded_complex', 'manual_dense', 'manual_shape_complex', '3dcg_modeling',
    'photo_component_detail', 'color_surface_shading', 'line_art_calibrated', 'line_art_exploded', 'color_complex', 'real_photo_complex', 'real_photo_standard', 'real_product_photo', 'color_explanatory_cutaway'
  ].includes(category.key);

  add('person', '人物追加（1名）', 1,
    !categoryIncludesPerson && includesAny(scopeText, ['人物', '作業者', '男性', '女性', '手を入', '手で操作']));

  add('new_drawing', '構造整理・新規作図', 0.5,
    !categoryIncludesStructure &&
    !['color_surface_shading', 'line_art_calibrated', 'line_art_exploded', 'real_product_photo', 'color', 'color_complex', 'real', 'real_photo_simple', 'real_photo_standard', 'real_photo_complex'].includes(category.key) &&
    includesAny(userText, ['構造整理', '新規作図', '簡略化']));

  add('two_panels', '2コマ化', 1, includesAny(scopeText, ['2コマ', '2 コマ', '二コマ']));
  add('three_panels', '3コマ化', 4, includesAny(scopeText, ['3コマ', '3 コマ', '三コマ']));
  add('angle', '別アングル作図', 2,
    category.key !== 'new_state' && hasRequestedAngleChange(userText));
  add('detail', '部分拡大図追加', 2, includesAny(scopeText, ['拡大図', '詳細図', '部分図']));

  const isCharacterIllustration =
    includesAny(userText, ['立ち絵', 'キャラクター', 'アニメ塗り', '人物イラスト']) ||
    (includesAny(aiText, ['立ち絵', 'キャラクター', 'アニメ塗り']) &&
      !input.isIndustrialProduct);
  // 「複雑な構造や断面はなし」などの否定文は複雑さの根拠にしない。
  // AIコメントだけで+5hを付ける場合は、視覚スコアによる裏付けも必須。
  const hasAffirmativeMachineStructure = (value: string) => {
    const keywords = ['内部機構', '内部部品', '多数部品', '30部品', '40部品', '50部品', '複雑な機械', '複雑な構造'];
    return keywords.some((keyword) => {
      let index = value.indexOf(keyword);
      while (index !== -1) {
        const after = value.slice(index + keyword.length).split(/[。\n！!？?]/, 1)[0].slice(0, 35);
        // 「複雑な構造や断面はなし」「内部部品は少ない」等も否定として扱う。
        const negative = /^(?:(?:や|と|、|，|･|・)[^。\n！!？?]{0,18})?(?:が|は|も|を|の|では|で)?(?:ほとんど|あまり)?(?:ない|なし|なく|少な|不要|見られない|認められない|必要ない|ではない|ではなく)/.test(after);
        if (!negative) return true;
        index = value.indexOf(keyword, index + keyword.length);
      }
      return false;
    });
  };
  const userMachineComplexity = hasAffirmativeMachineStructure(userText);
  const aiMachineComplexity = hasAffirmativeMachineStructure(positiveAiText);
  const strongVisualComplexity =
    (input.difficultyScore || 0) >= 65 &&
    ((input.partDensity || 0) >= 65 || (input.structureComplexity || 0) >= 65);
  const trulyComplexStructure =
    !isCharacterIllustration &&
    (userMachineComplexity || (aiMachineComplexity && strongVisualComplexity));
  add('complex_machine', '複雑な機械構造', 5,
    !categoryIncludesComplexity &&
    !['real_product_photo', 'real', 'equipment_concept', 'science_concept', 'isometric_composition'].includes(category.key) &&
    trulyComplexStructure);

  // サイエンス概念図のみ大きな情報設計補正を許可。
  if (category.key === 'science_concept') {
    add('concept_information_design', '情報整理・構成設計', 6,
      includesAny(userText, ['情報整理', 'レイアウト', '配置図', 'プレゼン', 'ポンチ絵', '技術内容']));
    add('concept_environment', '背景・環境表現', 5,
      includesAny(userText, ['海底', '海面', '地中', '地層', '背景', '環境', '地形']));
    add('concept_connections', '配管・ケーブル・流れの整理', 5,
      includesAny(userText, ['配管', 'ケーブル', '配線', '流れ', '接続']));
    add('concept_multi_equipment', '複数設備・構成要素', 5,
      includesAny(userText, ['複数機器', '複数設備', '設備配置', '複数の設備', '複数の機器']));
  }

  add('multi_people_env', '複数人物＋周辺環境', 6,
    !['isometric_composition', 'equipment_concept'].includes(category.key) &&
    includesAny(userText, ['複数人物', '2人', '3人', '二人', '三人']) &&
    includesAny(userText, ['背景', '周辺', '台車', '周辺機器']));

  // v4: 断面・透過補正はユーザーの明示指示、またはAIが肯定的に断面を認識した場合のみ。
  // 「断面図ではない」「断面や分解図ではなく」などの否定文では絶対に加算しない。
  const userExplicitCutaway = hasExplicitCutaway(userText);
  // AI説明文だけでは断面・透過の追加制作指示と確定しない。
  // ユーザーの明示的な依頼のみ追加工数の根拠とする。
  const aiExplicitCutaway = false;
  add('cutaway', '断面・透過表現', 3,
    !categoryIncludesStructure && (userExplicitCutaway || aiExplicitCutaway));

  add('cutaway_coloring', '部品の色分け・簡潔な陰影', 2,
    category.key === 'color_explanatory_cutaway');

  const adjustmentHours = adjustments.reduce((sum, item) => sum + item.hours, 0);
  const hours = round1(category.baseHours + adjustmentHours);
  const minHours = round1(Math.max(0.8, hours * 0.9));
  const maxHours = round1(hours * 1.15);

  let matchScore = 78;
  if (input.notes && input.notes.trim().length >= 15) matchScore += 5;
  if (input.aiSummary && input.aiSummary.trim().length >= 30) matchScore += 5;
  if (category.key !== 'photo') matchScore += 4;
  if (adjustments.length <= 2) matchScore += 3;
  if (adjustments.length >= 4) matchScore -= 8;
  if (category.key === 'science_concept' && adjustments.length >= 3) matchScore -= 5;
  matchScore = clamp(matchScore, 55, 95);

  return {
    categoryKey: category.key,
    category: category.label,
    baseHours: category.baseHours,
    adjustments,
    adjustmentHours: round1(adjustmentHours),
    hours,
    minHours,
    maxHours,
    matchScore,
    reason: category.reason,
  };
}

export function calculateIntegratedEstimate(input: {
  systemHours: number;
  aiHours?: number;
  masterHours: number;
  masterMatchScore: number;
  verifiedComplexFloorHours?: number;
  verifiedSimpleCeilingHours?: number;
}) {
  const values = [input.systemHours, input.aiHours || 0, input.masterHours].filter((v) => v > 0);
  if (values.length < 2) {
    return { hours: ceilHalf(Math.max(1, input.systemHours)), agreementScore: 70, level: '中', spreadRate: 0 };
  }

  const max = Math.max(...values);
  const min = Math.min(...values);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const spreadRate = mean > 0 ? (max - min) / mean : 0;

  const hasAi = !!input.aiHours && input.aiHours > 0;
  const systemWeight = hasAi ? 0.35 : 0.45;
  const aiWeight = hasAi ? 0.25 : 0;
  const masterWeight = hasAi ? 0.40 : 0.55;
  const weightedHours =
    input.systemHours * systemWeight +
    (input.aiHours || 0) * aiWeight +
    input.masterHours * masterWeight;

  const antiLowFloor =
    hasAi &&
    (input.aiHours || 0) > input.systemHours &&
    input.masterHours > input.systemHours
      ? Math.min(input.aiHours || input.masterHours, input.masterHours)
      : 0;

  // マスター適合度は分類の一致度であり、工数の正確性を保証しない。
  // 3方式の加重平均を基本とし、従来の過小見積り防止下限は維持する。
  // 検証済みの形状複雑カテゴリのみ、工数マスターの下限を保護。
  // 未検証のカテゴリや誤加算（断面/複雑構造）には適用しない。
  const verifiedFloor = input.verifiedComplexFloorHours && input.verifiedComplexFloorHours > 0
    ? Math.min(input.verifiedComplexFloorHours, input.masterHours)
    : 0;
  const provisionalHours = ceilHalf(Math.max(1, weightedHours, antiLowFloor, verifiedFloor));
  const hours = input.verifiedSimpleCeilingHours && input.verifiedSimpleCeilingHours > 0
    ? Math.min(provisionalHours, input.verifiedSimpleCeilingHours)
    : provisionalHours;

  let agreementScore = Math.round(100 - spreadRate * 70);
  agreementScore = Math.round((agreementScore * 0.7) + (input.masterMatchScore * 0.3));
  agreementScore = clamp(agreementScore, 45, 98);
  const level = agreementScore >= 85 ? '高' : agreementScore >= 65 ? '中' : '低';

  return { hours, agreementScore, level, spreadRate: round1(spreadRate * 100) };
}




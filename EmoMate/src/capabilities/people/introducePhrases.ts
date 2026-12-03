/**
 * Sentences that introduce someone to the character ("这是我妹妹") or say a known
 * person has arrived ("小雨来了"). Same approach as objectPhrases.ts.
 */

const RELATIONS =
  '妹妹|弟弟|哥哥|姐姐|爸爸|妈妈|爸|妈|父亲|母亲|爷爷|奶奶|外公|外婆|姥姥|姥爷|老公|老婆|丈夫|妻子|太太|先生|' +
  '男朋友|女朋友|男友|女友|对象|儿子|女儿|孩子|宝宝|朋友|好朋友|闺蜜|兄弟|同事|同学|室友|邻居|老板|领导|老师|' +
  '舅舅|舅妈|叔叔|阿姨|姑姑|姨|表哥|表姐|表妹|表弟|堂哥|堂姐|堂妹|堂弟|家人';

const ZH_PATTERNS = [
  new RegExp(`这(是|位是|位就是|就是)(我的?|咱)(${RELATIONS})`),
  /这位(是|就是)/,
  /介绍一下/,
  /(打个?|打声)招呼/,
  /认识一下/,
];

const EN_PATTERNS = [/\bthis is my\b/i, /\bmeet my\b/i, /\bsay hi\b/i, /\bintroduce\b/i];

export function detectIntroducePhrase(text: string, namesNeedingPhoto: string[]): boolean {
  const t = text.trim();
  if (!t) return false;
  if (ZH_PATTERNS.some((p) => p.test(t)) || EN_PATTERNS.some((p) => p.test(t))) return true;
  return namesNeedingPhoto.some((name) => {
    const n = name.trim();
    return n.length > 0 && (t.includes(`${n}来了`) || t.includes(`${n}又来了`) || t.includes(`${n}也来了`));
  });
}

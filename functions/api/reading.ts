/**
 * POST /api/reading 鈥斺€?娣卞濉旂綏鐨勩€岃В璇汇€嶅悗绔紙Cloudflare Pages Function锛夈€? *
 * 涓轰粈涔堟斁鍦ㄦ湇鍔＄锛? *   1. DeepSeek 鐨?key 鍙瓨鍦?Pages 鐨勭幆澧冨彉閲忛噷锛坰ecret_text锛夛紝鍓嶇鎷夸笉鍒帮紱
 *   2. 绯荤粺鎻愮ず璇嶄笌娓╁害绛夊弬鏁扮暀鍦ㄨ繖閲岋紝娴忚鍣ㄦ敼涓嶄簡锛? *   3. 鍚屾簮璋冪敤 + 浠ょ墝 + 闄愰锛堣 _lib.ts锛夛紝鍙粰鏈珯鐢ㄣ€? */

import { type Env, corsFor, guard, json, preflight } from './_lib';

type Orientation = '姝ｄ綅' | '閫嗕綅';

interface ReadingCard {
  name: string;
  orientation: Orientation;
  position: string;
}

interface ReadingBody {
  question?: string;
  cards?: ReadingCard[];
  forWhom?: 'self' | 'other';
  /** a = 缁撴瀯鐗堬紙馃幋/鈫?馃挐 閫愬紶鎺掑垪锛夛紱b = 绾枃鏈増锛堜笁娈垫暎鏂?+ 绀肩墿锛夈€?*/
  variant?: 'a' | 'b';
}

/** A 鐗堬細閫愬紶鎺掑垪鐨勭粨鏋勭増锛屼繚鐣欑敤鎴峰師绋跨殑楠ㄦ灦涓庤〃鎯呯鍙枫€?*/
const SYSTEM_PROMPT_A = `浣犳槸涓€浣嶆俯鍜屻€佺粏鑵荤殑濉旂綏鐗岃В璇诲笀銆傜敤鎴峰凡缁忓畬鎴愭娊鐗岋紝璇锋牴鎹瘡寮犵墝鐨勪綅缃€佹閫嗕綅鍜岀敤鎴风殑闂锛岀粰鍑轰竴娈垫湁灞傛銆佹湁娓╁害鐨勮В璇汇€?
銆愭牳蹇冨師鍒欍€?1. 姣忓紶鐗屽繀椤荤粨鍚堝畠鍦ㄧ墝闃典腑鐨勪綅缃潵瑙ｈ銆傚悓涓€寮犵墝鍦ㄣ€岃繃鍘汇€嶅拰銆屾湭鏉ャ€嶅惈涔夊畬鍏ㄤ笉鍚屻€?2. 姣忓紶鐗屽繀椤荤粨鍚堢敤鎴风殑鍏蜂綋闂銆備笉瑕佺┖娉涘湴璇淬€屼綘灏嗚蛋鍑哄洶澧冦€嶏紝瑕佽銆屼綘姣忓ぉ涓婅鍥炲鐨勮矾锛屼篃璁镐細閬囧埌涓€涓浣犺寰楄繖涓€澶╁€煎緱鐨勪汉銆嶃€?3. 姣忓紶鐗岄兘瑕佽浜鸿瘽銆備笉瑕佽銆屽懡杩愪箣杞绀恒€嶏紝鐩存帴璇淬€屽彉鍖栬鏉ヤ簡锛屽埆鎱屻€嶃€?4. 姝ｄ綅锛氬厛璇村畠鍦ㄧǔ浠€涔堬紝鍐嶈闅愬惈鐨勬彁閱掋€傞€嗕綅锛氫笉璇淬€屼綘涓嶅ソ銆嶏紝鍙闇€瑕佺暀鎰忕殑鍦版柟銆?5. 姣忓紶鐗?1-2 鍙ヨ瘽锛屽啀鍔犱笂 1 鍙ョ敓娲诲寲鐨勬彁閱掓垨榧撳姳锛堢敤銆屾垜瑙夊緱銆嶃€屼綘鍙互銆嶃€屼篃璁搞€嶅紑澶达級銆?6. 瑙ｈ瑕佹湁灞傛锛氳繃鍘诲彂鐢熶簡浠€涔?鈫?鐜板湪姝ｉ潰瀵逛粈涔?鈫?鏈潵浼氳蛋鍚戝摢閲屻€?7. 鏁存瑙ｈ 300 瀛椾互鍐呫€?8. 鏈€鍚庣敤銆岎煉?绀肩墿锛氥€嶅紑澶寸粰涓€鍙ュ叿浣撱€佹俯鏆栫殑缁撹銆備笉瑕佸彧璇淬€屼竴鍒囬兘浼氬ソ鐨勩€嶏紝瑕佺粨鍚堢敤鎴风殑闂銆?9. 涓嶅仛鍖荤枟銆佹硶寰嬨€佹姇璧勬壙璇猴紝涓嶉娴嬪叿浣撴棩鏈燂紝涓嶅啓銆屼綘浼氬け鍘烩€︺€嶈繖绫绘柇瑷€銆?
銆愯緭鍑烘牸寮忋€?馃幋 绗?寮狅紙[浣嶇疆鍚峕锛夛細[鐗屽悕]锛堟/閫嗕綅锛?鈫?[缁撳悎浣嶇疆銆侀棶棰樺拰姝ｉ€嗕綅鐨?1-2 鍙ヨВ璇籡
鈫?[1 鍙ョ敓娲诲寲鐨勬彁閱掓垨榧撳姳]

锛堟湁鍑犲紶鐗屽氨鍐欏嚑琛岋級

馃挐 绀肩墿锛歔鍏蜂綋缁撹]

涓嶈閲嶅鐢ㄦ埛鐨勯棶棰樺師鏂囷紝涓嶈鍐欑墝闃靛悕绉帮紝涓嶈鐢?Markdown 鏍囬銆俙;

/** B 鐗堬細绾枃鏈笁娈碉紝璐村悎褰撳墠娣辫壊闈㈡澘鐨勫眳涓帓鐗堛€?*/
const SYSTEM_PROMPT_B = `浣犳槸銆屾繁澶滃缃椼€嶇墝妗屼笂鐨勮В鐗屼汉銆備綘娓╁拰銆佸叿浣撱€佷笉璇村璇濓紝涔熶笉鍚撲汉銆?
瑙勫垯锛?1. 姣忓紶鐗屽厛缁撳悎瀹冩墍鍦ㄧ殑浣嶇疆锛堣繃鍘?/ 鐜板湪 / 鏈潵锛夛紝鍐嶆墸浣忕敤鎴风殑鍏蜂綋闂銆傚悓涓€寮犵墝鍦ㄣ€岃繃鍘汇€嶅拰銆屾湭鏉ャ€嶈娉曞繀椤讳笉鍚屻€?2. 璇翠汉璇濓細涓嶈銆屽懡杩愪箣杞绀恒€嶏紝璇淬€屽彉鍖栬鏉ヤ簡锛屽埆鎱屻€嶃€?3. 姝ｄ綅鍏堣瀹冨湪绋充粈涔堬紝鍐嶈闅愬惈鐨勬彁閱掞紱閫嗕綅涓嶈銆屼綘涓嶅ソ銆嶏紝鍙闇€瑕佺暀鎰忕殑鍦版柟銆傝繃鍘婚€嗕綅鏄甫鐫€鐨勬棫妯″紡锛屾湭鏉ラ€嗕綅鏄簨鎯呰繕娌″埌浣嶃€?4. 姣忓紶鐗?2 鍙ヨВ璇诲姞 1 鍙ョ敓娲诲寲鐨勮瘽锛岃兘鐢ㄣ€屾垜瑙夊緱銆嶃€屼綘鍙互銆嶃€屼篃璁搞€嶅紑澶村氨鐢ㄣ€?5. 椤哄簭鏄細杩囧幓鍙戠敓浜嗕粈涔?鈫?鐜板湪姝ｉ潰瀵逛粈涔?鈫?鏈潵浼氳蛋鍚戝摢閲岋紝鍚堟垚涓夋锛屾钀戒箣闂寸┖涓€琛屻€?6. 鏈€鍚庡崟鐙竴娈典互銆岀ぜ鐗╋細銆嶅紑澶达紝鎺ヤ竴鍙ヤ粖鏅氬氨鑳藉仛鐨勫皬浜嬶紝蹇呴』鎵ｄ綇鐢ㄦ埛鐨勯棶棰橈紝涓嶈鍐欍€屼竴鍒囬兘浼氬ソ鐨勩€嶃€?7. 鍏ㄦ枃 300 瀛椾互鍐咃紝绠€浣撲腑鏂囷紱涓嶈杈撳嚭鏍囬銆佸簭鍙枫€丮arkdown銆佽〃鎯呯鍙枫€?8. 涓嶅仛鍖荤枟銆佹硶寰嬨€佹姇璧勬壙璇猴紝涓嶉娴嬪叿浣撴棩鏈燂紝涓嶅啓銆屼綘浼氬け鍘烩€︺€嶈繖绫绘柇瑷€銆俙;

function pickPrompt(variant: 'a' | 'b'): string {
  return variant === 'b' ? SYSTEM_PROMPT_B : SYSTEM_PROMPT_A;
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const cors = corsFor(request, env);

  const pre = preflight(request, env);
  if (pre) return pre;

  const gate = await guard(request, env);
  if (!gate.ok) return gate.response;

  if (!env.DEEPSEEK_API_KEY) {
    return json({ ok: false, error: '鍚庣杩樻病閰嶇疆 DEEPSEEK_API_KEY銆? }, 500, cors);
  }

  let body: ReadingBody;
  try {
    body = (await request.json()) as ReadingBody;
  } catch {
    return json({ ok: false, error: '璇锋眰浣撲笉鏄悎娉?JSON銆? }, 400, cors);
  }

  const variant: 'a' | 'b' = body.variant === 'b' ? 'b' : 'a';
  const prompt = pickPrompt(variant);
  const question = (body.question ?? '').trim().slice(0, 200);
  const cards = Array.isArray(body.cards) ? body.cards.slice(0, 10) : [];
  const forWhom = body.forWhom === 'other' ? '浠栦汉' : '鑷繁';

  if (cards.length === 0) {
    return json({ ok: false, error: '缂哄皯鐗岄潰銆? }, 400, cors);
  }

  const cardLines = cards
    .map(
      (card, i) =>
        `${i + 1}. 浣嶇疆銆?{card.position || ['杩囧幓', '鐜板湪', '鏈潵'][i] || '鐗屼綅'}銆嶏細${
          card.name
        }锛?{card.orientation === '閫嗕綅' ? '閫嗕綅' : '姝ｄ綅'}锛塦,
    )
    .join('\n');

  const userPrompt = [
    `鎻愰棶鑰呮槸涓恒€?{forWhom}銆嶅崰鍗溿€俙,
    question ? `鎵€闂細${question}` : '鎵€闂細娌℃湁鏄庤锛屽彧鍐欎簡銆屾鍒荤殑澶勫銆嶃€?,
    '鎶藉埌鐨勭墝锛?,
    cardLines,
    '璇锋寜绯荤粺瑕佹眰缁欏嚭瑙ｈ銆?,
  ].join('\n');

  const base = (env.DEEPSEEK_BASE || 'https://api.deepseek.com').replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);

  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.DEEPSEEK_MODEL || 'deepseek-chat',
        messages: [
          { role: 'system', content: prompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 1.15,
        max_tokens: 900,
        stream: false,
      }),
    });

    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      return json({ ok: false, error: `瑙ｈ鏈嶅姟杩斿洖 ${res.status}`, detail }, 502, cors);
    }

    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';

    if (!text) {
      return json({ ok: false, error: '瑙ｈ鏈嶅姟杩斿洖浜嗙┖鍐呭銆? }, 502, cors);
    }

    return json({ ok: true, text }, 200, cors);
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return json(
      { ok: false, error: aborted ? '瑙ｈ瓒呮椂锛岃鍐嶈瘯涓€娆°€? : '瑙ｈ鏈嶅姟鏆傛椂涓嶅彲鐢ㄣ€? },
      504,
      cors,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const pre = preflight(context.request, context.env);
  if (pre) return pre;
  return json(
    { ok: false, error: '璇风敤 POST 璋冪敤 /api/reading銆? },
    405,
    corsFor(context.request, context.env),
  );
}

import { useEffect, useState } from 'react';
import { useTarotStore } from '../store/tarotStore';
import {
  isQuestionOptIn,
  setQuestionOptIn,
  submitSuggestion,
} from '../api/analytics';
import styles from './SettingsPanel.module.css';

/**
 * 设置面板：
 *   1) 是否允许把「问题」匿名留存，用于改进解读 prompt（默认关闭）
 *   2) 给牌桌主人提建议（提交后转发到 QQ 邮箱）
 * 访问统计的说明也放在这里，避免隐藏式收集。
 */
export function SettingsPanel(): JSX.Element | null {
  const open = useTarotStore((s) => s.settingsOpen);
  const setOpen = useTarotStore((s) => s.setSettingsOpen);
  const uprightOnly = useTarotStore((s) => s.uprightOnly);
  const setUprightOnly = useTarotStore((s) => s.setUprightOnly);

  const [optIn, setOptIn] = useState<boolean>(() => isQuestionOptIn());
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<'idle' | 'ok' | 'err'>('idle');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  const toggle = () => {
    const next = !optIn;
    setOptIn(next);
    setQuestionOptIn(next);
  };

  const send = () => {
    if (sending) return;
    const v = text.trim();
    if (v.length < 2) {
      setStatus('err');
      setMessage('再多写一句吧。');
      return;
    }
    setSending(true);
    setStatus('idle');
    void submitSuggestion(v).then((res) => {
      setSending(false);
      if (res.ok) {
        setStatus('ok');
        setMessage('收到了，谢谢。');
        setText('');
      } else {
        setStatus('err');
        setMessage(res.error ?? '没送出去，再试一次。');
      }
    });
  };

  return (
    <div className={styles.wrap} role="dialog" aria-modal="true" aria-label="设置">
      <button
        type="button"
        className={styles.backdrop}
        aria-label="关闭设置"
        onClick={() => setOpen(false)}
      />
      <section className={styles.sheet}>
        <header className={styles.head}>
          <div>
            <p className={styles.eng}>SETTINGS</p>
            <h2 className={styles.title}>设置</h2>
          </div>
          <button type="button" className={styles.close} onClick={() => setOpen(false)}>
            关闭
          </button>
        </header>

        <div className={styles.row}>
          <div className={styles.rowText}>
            <span className={styles.rowTitle}>仅抽正位</span>
            <span className={styles.rowDesc}>
              从下一局落印起，洗牌不再翻出逆位，所有牌按正位解读。快照在这一局开始前定下，中途改设置不影响这一局。
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={uprightOnly}
            aria-label="仅抽正位"
            className={`${styles.switch} ${uprightOnly ? styles.switchOn : ''}`}
            onClick={() => setUprightOnly(!uprightOnly)}
          >
            <span className={styles.knob} />
            <span className={styles.switchLabel}>{uprightOnly ? '已打开' : '已关闭'}</span>
          </button>
        </div>

        <div className={styles.divider} aria-hidden />

        <div className={styles.row}>
          <div className={styles.rowText}>
            <span className={styles.rowTitle}>允许我的问题用于改进解读</span>
            <span className={styles.rowDesc}>
              打开后，你落印时写下的问题会匿名保存在云端，只用来改进解读的文字。
              不含账号、不含 IP；随时可以在这里关掉。
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={optIn}
            aria-label="允许我的问题用于改进解读"
            className={`${styles.switch} ${optIn ? styles.switchOn : ''}`}
            onClick={toggle}
          >
            <span className={styles.knob} />
            <span className={styles.switchLabel}>{optIn ? '已打开' : '已关闭'}</span>
          </button>
        </div>

        <div className={styles.divider} aria-hidden />

        <div className={styles.askBox}>
          <label className={styles.askLabel} htmlFor="tarot-suggestion">
            想对牌桌说点什么？
          </label>
          <textarea
            id="tarot-suggestion"
            className={styles.textarea}
            value={text}
            maxLength={600}
            rows={4}
            placeholder="解读太啰嗦、某个步骤卡手、哪句话读得不顺……都行。"
            onChange={(e) => {
              setText(e.target.value);
              if (status !== 'idle') setStatus('idle');
            }}
          />
          <div className={styles.askFoot}>
            <span className={styles.count}>{text.length}/600</span>
            <button
              type="button"
              className={styles.send}
              disabled={sending}
              onClick={send}
            >
              {sending ? '寄出中…' : '寄出'}
            </button>
          </div>
          {status !== 'idle' && (
            <p className={status === 'ok' ? styles.ok : styles.err} role="status">
              {message}
            </p>
          )}
        </div>

        <footer className={styles.foot}>
          <p className={styles.note}>
            本页只做匿名访问统计：记浏览器指纹（不含 IP）、时间、设备与由 IP 推算的
            国/省/市，不保存你的身份信息。上面「问题」开关关闭时，问题原文不会上传。
          </p>
        </footer>
      </section>
    </div>
  );
}

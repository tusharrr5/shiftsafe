import { Pause, Play, Square, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ForecastChangeReport, OptimizerResult, ShiftAnalysis } from '../../../core/types';
import type { T } from '../App';
import type { Lang } from '../i18n';
import { briefingSpeech, buildBriefing } from '../lib/briefing';

const supported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

/** Picks a voice for the language; returns null rather than reading Hindi with an English voice. */
function pickVoice(lang: Lang): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  const prefix = lang === 'hi' ? 'hi' : 'en';
  return voices.find((v) => v.lang.toLowerCase() === (lang === 'hi' ? 'hi-in' : 'en-in'))
    ?? voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ?? null;
}

/**
 * "Listen to my shift": speaks a briefing built from calculated data. No microphone, never
 * autoplays, and always shows the same text as a fallback.
 */
export function Voice({ lang, t, analysis, opt, simulated, update = null }: {
  lang: Lang; t: T; analysis: ShiftAnalysis; opt: OptimizerResult; simulated: boolean; update?: ForecastChangeReport | null;
}) {
  const briefing = useMemo(() => buildBriefing(lang, analysis, opt, simulated, update), [lang, analysis, opt, simulated, update]);
  const speech = briefingSpeech(briefing);
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [open, setOpen] = useState(false);
  const [noVoice, setNoVoice] = useState(false);
  const utter = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => () => { if (supported()) window.speechSynthesis.cancel(); }, []);
  useEffect(() => {
    if (supported()) window.speechSynthesis.cancel();
    setState('idle');
    setNoVoice(false);
  }, [lang]);

  function play() {
    setOpen(true);
    if (!supported()) { setNoVoice(true); return; }
    const synth = window.speechSynthesis;
    if (state === 'paused') { synth.resume(); setState('playing'); return; }
    const voice = pickVoice(lang);
    if (!voice) { setNoVoice(true); return; }
    synth.cancel();
    const u = new SpeechSynthesisUtterance(speech);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.95;
    u.onend = () => setState('idle');
    u.onerror = () => setState('idle');
    utter.current = u;
    synth.speak(u);
    setState('playing');
  }

  function pause() {
    window.speechSynthesis.pause();
    setState('paused');
  }

  function stop() {
    window.speechSynthesis.cancel();
    setState('idle');
  }

  return (
    <div className="voice">
      <div className="voice-controls">
        {state === 'playing' ? (
          <button className="btn btn-secondary" onClick={pause}><Pause size={18} aria-hidden /> {t('pause')}</button>
        ) : (
          <button className="btn btn-secondary" onClick={play}>
            {state === 'paused' ? <Play size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
            {state === 'paused' ? t('resume') : t('listen')}
          </button>
        )}
        {state !== 'idle' && (
          <button className="btn btn-ghost" onClick={stop} aria-label={t('stop')}><Square size={16} aria-hidden /> {t('stop')}</button>
        )}
      </div>
      {open && (
        <div className="voice-text" role="region" aria-label={t('briefingText')}>
          {noVoice && <p className="small warn-text">{t(supported() ? 'noVoiceForLang' : 'noSpeech')}</p>}
          <p className="small muted">{t('dontUseWhileRiding')}</p>
          {briefing.intro && <p className="small"><strong>{briefing.intro}</strong></p>}
          <dl className="briefing">
            {briefing.sections.map((sec) => (
              <div key={sec.id}><dt>{sec.title}</dt><dd>{sec.text}</dd></div>
            ))}
          </dl>
          <p className="small muted">{briefing.outro}</p>
          <button className="btn-link" onClick={() => { stop(); setOpen(false); }}>{t('hideText')}</button>
        </div>
      )}
    </div>
  );
}

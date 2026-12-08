import { Icon } from '../icons.jsx';
import { tap } from '../haptics.js';
import { REPEAT_LABEL, REPEAT_NEXT } from '../player.jsx';

export function Transport({ p, narrow, controls }) {
  return (
             <div className="np-buttons" ref={controls}>
               <button className={p.shuffle ? 'icon-btn lit' : 'icon-btn'} onClick={() => {
                 tap();
                 p.toggleShuffle();
               }} aria-pressed={p.shuffle} aria-label="Zufällige Reihenfolge" title="Zufällige Reihenfolge">
                 <Icon name="shuffle" size={narrow ? 24 : 20} />
               </button>
               <button className="icon-btn np-skip" onClick={() => {
                 tap();
                 p.previous();
               }} aria-label="Zurück" title="Zurück (P)">
                 <Icon name="previous" size={narrow ? 34 : 26} />
               </button>
               <button className="play-btn big" onClick={() => {
    tap();
    p.toggle();
    }} aria-label={p.playing ? 'Pause' : 'Abspielen'}>
                 <Icon name={p.playing ? 'pause' : 'play'} size={30} />
               </button>
               <button className="icon-btn np-skip" onClick={() => {
                 tap();
                 p.next();
               }} aria-label="Weiter" title="Weiter (N)">
                 <Icon name="next" size={narrow ? 34 : 26} />
               </button>
               <button
                 className={p.repeat === 'off' ? 'icon-btn' : 'icon-btn lit'}
                 onClick={() => {
                   tap();
                   p.setRepeat(REPEAT_NEXT[p.repeat]);
                 }}
                 aria-label={REPEAT_LABEL[p.repeat]}
                 title={REPEAT_LABEL[p.repeat]}
               >
                 <Icon name="repeat" size={narrow ? 24 : 20} />
                 {p.repeat === 'one' && <span className="badge">1</span>}
               </button>
             </div>
  );
}

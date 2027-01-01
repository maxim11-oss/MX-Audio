import { Icon } from '../icons.jsx';
import Menu from '../Menu.jsx';
import ArtistLinks from '../ArtistLinks.jsx';
import { tap } from '../haptics.js';
import { SleepEntry } from './Sleep.jsx';
import { Marquee } from './Marquee.jsx';
import { Heart } from '../konzept/Heart.jsx';

export function TrackTitle({ track, p, artists, go, favorite, narrow, tablet, source, mobile, fresh }) {
  return (
    <>
               {narrow ? (
                 // Wie bei Spotify: Titel und Künstler links, das Herz rechts daneben; der Rest steht im Menü oben
                 <div className="np-title-phone">
                   {/* Neuer Titel: Text blendet kurz über (CSS, player-motion.css) */}
                   <div key={track.id} className={fresh ? undefined : 'np-swap'}>
                     {/* Tipp auf den Songnamen öffnet sein Album */}
                     <h1>
                       {track.albumId ? (
                         <button className="np-name" onClick={() => go({ type: 'album', id: track.albumId })} aria-label={`${track.name}, zum Album ${track.album}`}>
                           <Marquee>{track.name}</Marquee>
                         </button>
                       ) : (
                         <Marquee>{track.name}</Marquee>
                       )}
                     </h1>
                     {artists.length ? (
                       // Jeder Name ein eigener Knopf; die Fläche zum Antippen (44 Pixel) liefern np-artist und die Marquee
                       <span className="np-artist">
                         <Marquee tall>
                           <ArtistLinks track={track} go={go} touch inherit />
                         </Marquee>
                       </span>
                     ) : track.artistId ? (
                       <button className="np-artist" onClick={() => go({ type: 'artist', id: track.artistId, name: track.mainArtist || track.artist.split(', ')[0] })}>
                         <Marquee>{track.artist}</Marquee>
                       </button>
                     ) : (
                       <span className="np-artist">
                         <Marquee>{track.artist}</Marquee>
                       </span>
                     )}
                   </div>
                   {/* Lokale Dateien kennt Jellyfin nicht, also auch nicht als Favorit */}
                   {!track.local && <button
                     className={favorite ? 'icon-btn np-heart lit' : 'icon-btn np-heart'}
                     onClick={(e) => {
                       tap();
                       if (!favorite) {
                         const button = e.currentTarget;
                         button.classList.add('pop');
                         // Kommt animationend nie (Fenster im Hintergrund), räumt der Zeitgeber auf
                         const done = () => button.classList.remove('pop');
                         button.addEventListener('animationend', done, { once: true });
                         setTimeout(done, 600);
                       }
                       p.toggleFavorite(track);
                     }}
                     aria-pressed={favorite}
                     aria-label={favorite ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
                   >
                     <Heart on={favorite} id={track.id} size={26} />
                   </button>}
                 </div>
               ) : (
               <div className="np-title">
                 <div>
                   <h1>
                     {track.albumId ? (
                       <button className="np-name" onClick={() => go({ type: 'album', id: track.albumId })} title={`${track.name} (zum Album ${track.album})`}>
                         <span className="player-clamp">{track.name}</span>
                       </button>
                     ) : (
                       <span className="player-clamp" title={track.name}>
                         {track.name}
                       </span>
                     )}
                   </h1>
                   <p title={track.album ? `${track.artist} · ${track.album}` : track.artist}>
                     {artists.length ? (
                       <ArtistLinks track={track} go={go} />
                     ) : track.artistId ? (
                       <button className="link" onClick={() => go({ type: 'artist', id: track.artistId, name: (track.mainArtist || track.artist.split(', ')[0]) })}>
                         {track.artist}
                       </button>
                     ) : (
                       track.artist
                     )}
                     {/* Am Tablet führt schon der Titel zum Album */}
                     {track.albumId && !tablet && (
                       <>
                         {' · '}
                         <button className="link" onClick={() => go({ type: 'album', id: track.albumId })}>
                           {track.album}
                         </button>
                       </>
                     )}
                   </p>
                   {(mobile || source) && !tablet && <p className="np-format mono">{mobile || `Originaldatei · ${source}`}</p>}
                   {track.spotify && <p className="np-format mono">Von Spotify</p>}
                   {track.local && <p className="np-format mono">Von diesem PC</p>}
                 </div>
                 {!track.local && <button
                   className={favorite ? 'icon-btn np-heart lit' : 'icon-btn np-heart'}
                   onClick={() => {
      tap();
      p.toggleFavorite(track);
      }}
                   aria-pressed={favorite}
                   aria-label={favorite ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
                   title={favorite ? 'Aus den Favoriten entfernen (F)' : 'Zu den Favoriten (F)'}
                 >
                   <Heart on={favorite} id={track.id} size={24} />
                 </button>}
                 {/* Am Tablet stehen Radio und Schlummern nicht mehr als Knöpfe unter dem Player, sondern hier im Menü */}
                 {tablet && (
                   <>
                     <Menu label="Mehr zum Titel" icon="more">
                       {!track.spotify && !track.local && (
                         <button role="menuitem" onClick={() => p.startRadio(track.id)}>
                           Radio starten
                         </button>
                       )}
                       {!track.spotify && !track.local && (
                         <button role="menuitem" onClick={() => window.dispatchEvent(new CustomEvent('app:add-to-playlist', { detail: [{ id: track.id, name: track.name }] }))}>
                           Zur Playlist hinzufügen
                         </button>
                       )}
                       {/* Wie am Handy eine Zeile; erst ein Tipp zeigt die Zeiten */}
                       {!p.remote && <SleepEntry sleep={p.sleep} sleepIn={p.sleepIn} />}
                     </Menu>
                   </>
                 )}
               </div>
               )}
    </>
  );
}

import { Icon } from './icons.jsx';
import { usePlayer } from './player.jsx';

// Umschalten zwischen Musikvideo (mit dem Ton des Videos) und der Datei; nur zu sehen, wenn es ein Video gibt.
// Die Wahl gilt für alle folgenden Titel, wie der Schalter bei Spotify.
export default function VideoSwitch({ className = 'video-switch' }) {
  const { video, videoMode, setVideoMode } = usePlayer();
  if (!video) return null;
  const label = video.kind === 'official' ? 'Video' : /visuali[sz]er/i.test(video.title) ? 'Visualizer' : 'Lyric-Video';
  return (
    <div className={className} role="group" aria-label="Video oder nur Ton">
      <button aria-pressed={!videoMode} onClick={() => setVideoMode(false)}>
        <Icon name="musik" size={16} /> Titel
      </button>
      <button aria-pressed={videoMode} onClick={() => setVideoMode(true)} title={`${video.title} · ${video.channel}`}>
        <Icon name="video" size={16} /> {label}
      </button>
    </div>
  );
}

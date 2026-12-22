// Nur für die Oberflächentests, wird dem Dienst social/ beim Start vorgeladen (--import): Ein Testlauf macht mit einem
// einzigen Konto in Minuten, was sonst ein halber Tag ist (zig Neuladungen, bis zu vier Geräte zugleich). Damit träfe er die
// Grenze von 120 Anfragen je Minute, und Freunde, Profil oder MX Connect fielen mitten im Test für kurze Zeit aus. Die
// Grenzen selbst prüfen die Tests in test/social/ am unveränderten Dienst.
import { LIMITS } from '../../social/limits.js';

for (const name of ['requests', 'api', 'fresh']) LIMITS[name] = [LIMITS[name][0], 100_000, LIMITS[name][2]];
